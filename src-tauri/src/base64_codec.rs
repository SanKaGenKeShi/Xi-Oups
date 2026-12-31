//! Strict base64 decoding at the IPC boundary for binary export commands.

const BASE64_ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn decode_base64_value(character: u8) -> Option<u8> {
    BASE64_ALPHABET.iter().position(|candidate| *candidate == character).map(|index| index as u8)
}

/// Accepts canonical padded base64 only; rejects whitespace, invalid chars, bad length and trailing bits.
pub fn decode_strict_base64(input: &str) -> Result<Vec<u8>, String> {
    let bytes = input.as_bytes();
    if bytes.is_empty() || bytes.len() % 4 != 0 {
        return Err("invalid base64 length".to_string());
    }
    let mut output = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks_exact(4) {
        let first = decode_base64_value(chunk[0]).ok_or_else(|| "invalid base64 character".to_string())?;
        let second = decode_base64_value(chunk[1]).ok_or_else(|| "invalid base64 character".to_string())?;
        let third = match chunk[2] {
            b'=' => None,
            value => Some(decode_base64_value(value).ok_or_else(|| "invalid base64 character".to_string())?),
        };
        let fourth = match chunk[3] {
            b'=' => None,
            value => Some(decode_base64_value(value).ok_or_else(|| "invalid base64 character".to_string())?),
        };
        if first > 63 || second > 63 || third.is_some_and(|value| value > 63) || fourth.is_some_and(|value| value > 63) {
            return Err("invalid base64 character".to_string());
        }
        if third.is_none() && fourth.is_some() {
            return Err("invalid base64 padding".to_string());
        }
        output.push((first << 2) | (second >> 4));
        if let Some(third_value) = third {
            output.push((second << 4) | (third_value >> 2));
            if let Some(fourth_value) = fourth {
                output.push((third_value << 6) | fourth_value);
            } else if third_value & 0x0F != 0 {
                return Err("invalid base64 trailing bits".to_string());
            }
        } else if second & 0x0F != 0 {
            return Err("invalid base64 trailing bits".to_string());
        }
    }
    Ok(output)
}

/// Encodes arbitrary bytes as canonical padded base64 for IPC export payloads.
pub fn encode_strict_base64(input: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let combined = (chunk[0] as u32) << 16
            | (chunk.get(1).copied().unwrap_or(0) as u32) << 8
            | chunk.get(2).copied().unwrap_or(0) as u32;
        result.push(ALPHABET[((combined >> 18) & 63) as usize] as char);
        result.push(ALPHABET[((combined >> 12) & 63) as usize] as char);
        result.push(
            if chunk.len() > 1 {
                ALPHABET[((combined >> 6) & 63) as usize] as char
            } else {
                '='
            },
        );
        result.push(
            if chunk.len() > 2 {
                ALPHABET[(combined & 63) as usize] as char
            } else {
                '='
            },
        );
    }
    result
}

#[cfg(test)]
mod tests {
    use super::decode_strict_base64;

    #[test]
    fn strict_base64_round_trip_and_rejects_invalid_input() {
        let raw: Vec<u8> = vec![0x50, 0x4B, 0x03, 0x04, 0x00, 0xE4, 0xB8, 0xAD, 0x00, 0xFF];
        let encoded = base64_encode_reference(&raw);
        assert_eq!(decode_strict_base64(&encoded).unwrap(), raw);
        assert!(decode_strict_base64("").is_err());
        assert!(decode_strict_base64("AAAA").is_ok());
        assert!(decode_strict_base64("AA=A").is_err());
        assert!(decode_strict_base64("A=AA").is_err());
        assert!(decode_strict_base64("AB==").is_err(), "non-zero trailing bits must be rejected");
        assert!(decode_strict_base64("AAA").is_err());
        assert!(decode_strict_base64("AA A").is_err());
    }

    fn base64_encode_reference(raw: &[u8]) -> String {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut result = String::new();
        for chunk in raw.chunks(3) {
            let combined = (chunk[0] as u32) << 16
                | (chunk.get(1).copied().unwrap_or(0) as u32) << 8
                | chunk.get(2).copied().unwrap_or(0) as u32;
            result.push(TABLE[((combined >> 18) & 63) as usize] as char);
            result.push(TABLE[((combined >> 12) & 63) as usize] as char);
            result.push(if chunk.len() > 1 { TABLE[((combined >> 6) & 63) as usize] as char } else { '=' });
            result.push(if chunk.len() > 2 { TABLE[(combined & 63) as usize] as char } else { '=' });
        }
        result
    }
}
