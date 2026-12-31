use std::ffi::{CStr, c_char, c_int, c_void};
use std::ptr;

use rusqlite::ffi::{
    FTS5_TOKENIZE_AUX, FTS5_TOKENIZE_QUERY, FTS5_TOKEN_COLOCATED, SQLITE_ERROR, SQLITE_OK,
    Fts5Tokenizer, fts5_api, fts5_tokenizer,
};
use rusqlite::{Connection, OptionalExtension, Result};

const FTS5_API_PTR_TYPE: &CStr = c"fts5_api_ptr";
const TOKENIZER_NAME: &CStr = c"cjk";

type XToken = unsafe extern "C" fn(*mut c_void, c_int, *const c_char, c_int, c_int, c_int) -> c_int;

unsafe extern "C" fn tokenizer_create(
    _user_data: *mut c_void,
    _args: *mut *const c_char,
    _arg_count: c_int,
    out: *mut *mut Fts5Tokenizer,
) -> c_int {
    unsafe { *out = 1 as *mut Fts5Tokenizer };
    SQLITE_OK
// The tokenizer is stateless; a non-null sentinel satisfies FTS5's handle contract.
}

unsafe extern "C" fn tokenizer_delete(_tokenizer: *mut Fts5Tokenizer) {}

unsafe extern "C" fn tokenizer_tokenize(
    _tokenizer: *mut Fts5Tokenizer,
    context: *mut c_void,
    flags: c_int,
    text: *const c_char,
    text_len: c_int,
    token_callback: Option<XToken>,
) -> c_int {
    let Some(token_callback) = token_callback else {
        return SQLITE_OK;
    };
    let chars: Vec<(usize, char)> = std::str::from_utf8(unsafe {
        std::slice::from_raw_parts(text.cast::<u8>(), text_len as usize)
    })
    .expect("FTS5 input must be valid UTF-8")
    .char_indices()
    .collect();

    let is_query = flags & (FTS5_TOKENIZE_QUERY | FTS5_TOKENIZE_AUX) != 0;

    // Marking the bigram's constituent unigrams colocated during queries makes a 2-character
    // query like 沈砚 match adjacent document characters rather than unrelated unigrams.
    for (index, &(start, ch)) in chars.iter().enumerate() {
        let end = start + ch.len_utf8();
        let rc = unsafe {
            token_callback(
                context,
                0,
                text.add(start),
                ch.len_utf8() as c_int,
                start as c_int,
                end as c_int,
            )
        };
        if rc != SQLITE_OK {
            return rc;
        }
        if let Some(&(_, next)) = chars.get(index + 1) {
            let next_end = end + next.len_utf8();
            let rc = unsafe {
                token_callback(
                    context,
                    if is_query { FTS5_TOKEN_COLOCATED } else { 0 },
                    text.add(start),
                    (next_end - start) as c_int,
                    start as c_int,
                    next_end as c_int,
                )
            };
            if rc != SQLITE_OK {
                return rc;
            }
        }
    }
    SQLITE_OK
}

fn fetch_fts5_api(conn: &Connection) -> Result<*mut fts5_api> {
    let sql = c"SELECT fts5(?1)";
    let mut raw_statement: *mut rusqlite::ffi::sqlite3_stmt = ptr::null_mut();
    let prepare_rc = unsafe {
        rusqlite::ffi::sqlite3_prepare_v2(
            conn.handle(),
            sql.as_ptr(),
            -1,
            &mut raw_statement,
            ptr::null_mut(),
        )
    };
    if prepare_rc != SQLITE_OK {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(prepare_rc),
            Some("failed to prepare fts5(?1)".to_string()),
        ));
    }
    let mut api_ptr: *mut fts5_api = ptr::null_mut();
    let api_ptr_address = (&mut api_ptr as *mut *mut fts5_api).cast::<c_void>();
    let bind_rc = unsafe {
        rusqlite::ffi::sqlite3_bind_pointer(
            raw_statement,
            1,
            api_ptr_address,
            FTS5_API_PTR_TYPE.as_ptr(),
            None,
        )
    };
    if bind_rc != SQLITE_OK {
        unsafe { rusqlite::ffi::sqlite3_finalize(raw_statement) };
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(bind_rc),
            Some("failed to bind fts5_api_ptr".to_string()),
        ));
    }
    let step_rc = unsafe { rusqlite::ffi::sqlite3_step(raw_statement) };
    unsafe { rusqlite::ffi::sqlite3_finalize(raw_statement) };
    if step_rc != rusqlite::ffi::SQLITE_DONE && step_rc != rusqlite::ffi::SQLITE_ROW {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(step_rc),
            Some("fts5(?1) failed".to_string()),
        ));
    }
    if api_ptr.is_null() {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(SQLITE_ERROR),
            Some("FTS5 did not provide fts5_api pointer".to_string()),
        ));
    }
    Ok(api_ptr)
}

pub fn register_cjk_tokenizer(conn: &Connection) -> Result<()> {
    let api_ptr = fetch_fts5_api(conn)?;
    let mut tokenizer = fts5_tokenizer {
        xCreate: Some(tokenizer_create),
        xDelete: Some(tokenizer_delete),
        xTokenize: Some(tokenizer_tokenize),
    };
    // SQLite's xCreateTokenizer appends a duplicate module for an existing name instead of
    // failing, so check first to keep repeated calls on one connection idempotent.
    let mut found = fts5_tokenizer {
        xCreate: None,
        xDelete: None,
        xTokenize: None,
    };
    let mut user_data = ptr::null_mut();
    let find_rc = unsafe {
        ((*api_ptr).xFindTokenizer.ok_or_else(|| {
            rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(SQLITE_ERROR),
                Some("xFindTokenizer missing".to_string()),
            )
        })?)(
            api_ptr,
            TOKENIZER_NAME.as_ptr(),
            &mut user_data,
            &mut found,
        )
    };
    if find_rc == SQLITE_OK {
        return Ok(());
    }

    let create_tokenizer = unsafe { (*api_ptr).xCreateTokenizer.ok_or_else(|| {
        rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(SQLITE_ERROR),
            Some("xCreateTokenizer missing".to_string()),
        )
    })? };
    let rc = unsafe {
        create_tokenizer(
            api_ptr,
            TOKENIZER_NAME.as_ptr(),
            ptr::null_mut(),
            &mut tokenizer,
            None,
        )
    };
    if rc != SQLITE_OK {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rc),
            Some("xCreateTokenizer failed".to_string()),
        ));
    }
    Ok(())
}

pub fn open_index_db() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    register_cjk_tokenizer(&conn)?;
    conn.execute_batch("CREATE VIRTUAL TABLE scene_fts USING fts5(body, tokenize='cjk');")?;
    Ok(conn)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn search(query: &str) -> Option<String> {
        let conn = open_index_db().unwrap();
        conn.execute(
            "INSERT INTO scene_fts(body) VALUES (?1)",
            ["沈砚把茶杯放在桌上，林清走进来"],
        )
        .unwrap();
        conn.query_row(
            "SELECT body FROM scene_fts WHERE scene_fts MATCH ?1",
            [query],
            |row| row.get(0),
        )
        .optional()
        .unwrap()
    }

    #[test]
    fn two_char_chinese_name_matches() {
        assert!(search("沈砚").is_some(), "2-char name 沈砚 must match");
    }

    #[test]
    fn two_char_word_matches_and_unrelated_word_does_not() {
        assert!(search("茶杯").is_some(), "2-char word 茶杯 must match");
        assert!(search("张三").is_none(), "unrelated name must not match");
    }

    #[test]
    fn phrase_order_is_respected() {
        assert!(search("砚沈").is_none(), "reversed bigram must not match");
    }

    #[test]
    fn registering_cjk_tokenizer_twice_on_one_connection_is_idempotent() {
        let conn = open_index_db().unwrap();
        register_cjk_tokenizer(&conn).unwrap();
        register_cjk_tokenizer(&conn).unwrap();
        conn.execute(
            "INSERT INTO scene_fts(body) VALUES (?1)",
            ["沈砚把茶杯放在桌上"],
        )
        .unwrap();
        let hit: Option<String> = conn
            .query_row(
                "SELECT body FROM scene_fts WHERE scene_fts MATCH ?1",
                ["沈砚"],
                |row| row.get(0),
            )
            .optional()
            .unwrap();
        assert!(hit.is_some(), "repeated registration must keep tokenizer usable");
    }

    #[test]
    fn utf8_byte_offsets_convert_to_utf16() {
        let text = "沈砚把茶杯放在桌上 😀 结束";
        let needle = "😀";
        let byte_start = text.find(needle).unwrap();
        let utf16_start: usize = text[..byte_start].encode_utf16().count();
        assert_eq!(text[byte_start..].chars().next(), Some('😀'));
        assert_eq!(utf16_start, 10);
    }
}
