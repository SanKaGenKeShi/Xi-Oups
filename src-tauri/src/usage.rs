use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// 未知模型以 0 记账并标记未定价，避免编造价格。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ModelPriceEntry {
    pub input_per_million: f64,
    pub output_per_million: f64,
    pub cache_write_per_million: f64,
    pub cache_read_per_million: f64,
}

impl Default for ModelPriceEntry {
    fn default() -> Self {
        Self {
            input_per_million: 0.0,
            output_per_million: 0.0,
            cache_write_per_million: 0.0,
            cache_read_per_million: 0.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BillingConvention {
    Anthropic,
    OpenAi,
    /// DeepSeek：prompt_cache_hit_tokens 与 prompt_cache_miss_tokens 构成全部输入。
    DeepSeek,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(default)]
pub struct UsageGroupKey {
    pub project_id: String,
    pub task_slot: String,
    pub date: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct UsageRecord {
    pub operation_id: String,
    pub project_id: String,
    pub task_slot: String,
    pub provider_id: String,
    pub model_id: String,
    pub recorded_at: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub cost_usd: f64,
    pub priced: bool,
    pub price_source: String,
}

impl Default for UsageRecord {
    fn default() -> Self {
        Self {
            operation_id: String::new(),
            project_id: String::new(),
            task_slot: String::new(),
            provider_id: String::new(),
            model_id: String::new(),
            recorded_at: String::new(),
            input_tokens: 0,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            cost_usd: 0.0,
            priced: false,
            price_source: "unpriced".to_string(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct UsageTotals {
    pub call_count: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub cost_usd: f64,
    pub unpriced_calls: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PriceTableEntry {
    pub price: ModelPriceEntry,
    pub convention: BillingConvention,
}

/// 单价口径按 LiteLLM `model_prices_and_context_window.json` 折算为每百万 token。
///
/// Anthropic 的 `cache_write_per_million` 是 5 分钟写入 1.25× 单价（1 小时写入为 2×），
/// `cache_read_per_million` 约为输入价的 0.1×，三桶互斥不与写入/读取相加。
/// OpenAI 的 `cache_read_per_million` 仅用于已从 `input_tokens` 中拆出的缓存命中部分打折。
/// DeepSeek 的 `cache_read_per_million` 约为未命中输入价的 2%–3%，命中与未命中之和才是总输入。
pub const BUILTIN_PRICE_TABLE_JSON: &str = r#"{
  "claude-opus-4-6": {
    "price": {"input_per_million": 5.0, "output_per_million": 25.0, "cache_write_per_million": 6.25, "cache_read_per_million": 0.5},
    "convention": "anthropic"
  },
  "claude-sonnet-4-6": {
    "price": {"input_per_million": 3.0, "output_per_million": 15.0, "cache_write_per_million": 3.75, "cache_read_per_million": 0.3},
    "convention": "anthropic"
  },
  "claude-haiku-4-5-20251001": {
    "price": {"input_per_million": 1.0, "output_per_million": 5.0, "cache_write_per_million": 1.25, "cache_read_per_million": 0.1},
    "convention": "anthropic"
  },
  "gpt-4o": {
    "price": {"input_per_million": 2.5, "output_per_million": 10.0, "cache_write_per_million": 2.5, "cache_read_per_million": 1.25},
    "convention": "open_ai"
  },
  "gpt-4.1": {
    "price": {"input_per_million": 2.0, "output_per_million": 8.0, "cache_write_per_million": 2.0, "cache_read_per_million": 0.5},
    "convention": "open_ai"
  },
  "gpt-5": {
    "price": {"input_per_million": 1.25, "output_per_million": 10.0, "cache_write_per_million": 1.25, "cache_read_per_million": 0.125},
    "convention": "open_ai"
  },
  "deepseek-chat": {
    "price": {"input_per_million": 0.28, "output_per_million": 0.42, "cache_write_per_million": 0.28, "cache_read_per_million": 0.028},
    "convention": "deep_seek"
  },
  "deepseek-reasoner": {
    "price": {"input_per_million": 0.28, "output_per_million": 0.42, "cache_write_per_million": 0.28, "cache_read_per_million": 0.028},
    "convention": "deep_seek"
  }
}"#;

pub fn builtin_price_table() -> BTreeMap<String, PriceTableEntry> {
    serde_json::from_str(BUILTIN_PRICE_TABLE_JSON).expect("builtin price table must be valid JSON")
}

pub fn merge_price_overrides(
    builtin: &BTreeMap<String, PriceTableEntry>,
    overrides_json: &str,
) -> Result<BTreeMap<String, PriceTableEntry>, String> {
    let overrides: BTreeMap<String, serde_json::Value> =
        serde_json::from_str(overrides_json).map_err(|error| error.to_string())?;
    let mut merged = builtin.clone();
    for (model_id, value) in overrides {
        let entry: PriceTableEntry = match merged.get(&model_id) {
            Some(existing) => {
                let mut patch = serde_json::to_value(existing).map_err(|error| error.to_string())?;
                merge_json_objects(&mut patch, value);
                serde_json::from_value(patch).map_err(|error| error.to_string())?
            }
            None => serde_json::from_value(value).map_err(|error| error.to_string())?,
        };
        merged.insert(model_id, entry);
    }
    Ok(merged)
}

fn merge_json_objects(target: &mut serde_json::Value, patch: serde_json::Value) {
    if !target.is_object() || !patch.is_object() {
        *target = patch;
        return;
    }
    let (Some(target_object), Some(patch_object)) = (target.as_object_mut(), patch.as_object())
    else {
        return;
    };
    for (key, value) in patch_object {
        if let Some(nested_target) = target_object.get_mut(key) {
            merge_json_objects(nested_target, value.clone());
        } else {
            target_object.insert(key.clone(), value.clone());
        }
    }
}

pub fn convention_for_model(model_id: &str) -> BillingConvention {
    let lower = model_id.to_ascii_lowercase();
    if lower.starts_with("claude-") {
        BillingConvention::Anthropic
    } else if lower.starts_with("deepseek-") {
        BillingConvention::DeepSeek
    } else {
        BillingConvention::OpenAi
    }
}

pub fn compute_usage_cost(
    usage: &mut UsageRecord,
    price_table: &BTreeMap<String, PriceTableEntry>,
) {
    let entry = price_table.get(&usage.model_id).cloned().unwrap_or(PriceTableEntry {
        price: ModelPriceEntry::default(),
        convention: convention_for_model(&usage.model_id),
    });
    let price = entry.price;
    let convention = entry.convention;

    match convention {
        BillingConvention::Anthropic => {
            // input / cache_creation / cache_read 是互斥三桶；总输入等于三者之和。
            let input_cost = units_to_millions(usage.input_tokens) * price.input_per_million;
            let cache_write_cost =
                units_to_millions(usage.cache_write_tokens) * price.cache_write_per_million;
            let cache_read_cost =
                units_to_millions(usage.cache_read_tokens) * price.cache_read_per_million;
            let output_cost = units_to_millions(usage.output_tokens) * price.output_per_million;
            usage.cost_usd = input_cost + cache_write_cost + cache_read_cost + output_cost;
        }
        BillingConvention::OpenAi => {
            // cached_tokens 已包含在 prompt_tokens 内，只对命中部分按差额抵扣。
            let cache_read_tokens = usage.cache_read_tokens.min(usage.input_tokens);
            let uncached_tokens = usage.input_tokens - cache_read_tokens;
            let input_cost = units_to_millions(uncached_tokens) * price.input_per_million;
            let cache_read_cost =
                units_to_millions(cache_read_tokens) * price.cache_read_per_million;
            let output_cost = units_to_millions(usage.output_tokens) * price.output_per_million;
            usage.cost_usd = input_cost + cache_read_cost + output_cost;
        }
        BillingConvention::DeepSeek => {
            // 顶层 prompt_cache_hit_tokens 与 prompt_cache_miss_tokens 无重叠，直接分别计价。
            let cache_read_tokens = usage.cache_read_tokens.min(usage.input_tokens);
            let miss_tokens = usage.input_tokens - cache_read_tokens;
            let miss_cost = units_to_millions(miss_tokens) * price.input_per_million;
            let hit_cost = units_to_millions(cache_read_tokens) * price.cache_read_per_million;
            let output_cost = units_to_millions(usage.output_tokens) * price.output_per_million;
            usage.cost_usd = miss_cost + hit_cost + output_cost;
        }
    }

    usage.priced = price_table.contains_key(&usage.model_id);
    usage.price_source = if usage.priced { "builtin" } else { "unpriced" }.to_string();
}

pub fn compute_usage_totals(
    records: &[UsageRecord],
    price_table: &BTreeMap<String, PriceTableEntry>,
) -> BTreeMap<UsageGroupKey, UsageTotals> {
    let mut totals_by_group: BTreeMap<UsageGroupKey, UsageTotals> = BTreeMap::new();
    for record in records {
        let mut priced_record = record.clone();
        compute_usage_cost(&mut priced_record, price_table);
        let group_key = UsageGroupKey {
            project_id: record.project_id.clone(),
            task_slot: record.task_slot.clone(),
            date: record.recorded_at.chars().take(10).collect(),
        };
        let totals = totals_by_group.entry(group_key).or_default();
        totals.call_count += 1;
        totals.input_tokens += record.input_tokens;
        totals.output_tokens += record.output_tokens;
        totals.cache_write_tokens += record.cache_write_tokens;
        totals.cache_read_tokens += record.cache_read_tokens;
        totals.cost_usd += priced_record.cost_usd;
        if !priced_record.priced {
            totals.unpriced_calls += 1;
        }
    }
    totals_by_group
}

fn units_to_millions(tokens: u64) -> f64 {
    tokens as f64 / 1_000_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn usage_for(model_id: &str, input_tokens: u64, output_tokens: u64, cache_read_tokens: u64, cache_write_tokens: u64) -> UsageRecord {
        UsageRecord {
            operation_id: "operation-1".to_string(),
            provider_id: "provider-1".to_string(),
            model_id: model_id.to_string(),
            input_tokens,
            output_tokens,
            cache_write_tokens,
            cache_read_tokens,
            ..UsageRecord::default()
        }
    }

    #[test]
    fn builtin_table_has_at_least_six_entries() {
        assert!(builtin_price_table().len() >= 6);
    }

    #[test]
    fn anthropic_three_buckets_are_additive() {
        let table = builtin_price_table();
        let mut usage = usage_for("claude-sonnet-4-6", 1_000_000, 1_000_000, 1_000_000, 1_000_000);
        compute_usage_cost(&mut usage, &table);
        assert!((usage.cost_usd - 22.05).abs() < 1e-9);
        assert!(usage.priced);
    }

    #[test]
    fn openai_cached_tokens_are_not_added_to_prompt_tokens() {
        let table = builtin_price_table();
        let mut usage = usage_for("gpt-4.1", 1_000_000, 0, 400_000, 0);
        compute_usage_cost(&mut usage, &table);
        assert!((usage.cost_usd - 1.4).abs() < 1e-9);
    }

    #[test]
    fn deepseek_cache_hit_and_miss_partition_input() {
        let table = builtin_price_table();
        let mut usage = usage_for("deepseek-chat", 1_000_000, 1_000_000, 900_000, 0);
        compute_usage_cost(&mut usage, &table);
        assert!((usage.cost_usd - 0.4732).abs() < 1e-9);
    }

    #[test]
    fn unknown_model_is_zero_priced_and_unmarked() {
        let table = builtin_price_table();
        let mut usage = usage_for("some-local-gguf", 100_000, 50_000, 0, 0);
        compute_usage_cost(&mut usage, &table);
        assert_eq!(usage.cost_usd, 0.0);
        assert!(!usage.priced);
        assert_eq!(usage.price_source, "unpriced");
    }

    #[test]
    fn custom_overrides_merge_partially_with_builtin() {
        let mut table = builtin_price_table();
        let overrides = r#"{"claude-sonnet-4-6": {"price": {"input_per_million": 9.0}}, "my-fine-tune": {"price": {"input_per_million": 1.0, "output_per_million": 2.0}, "convention": "open_ai"}}"#;
        table = merge_price_overrides(&table, overrides).expect("overrides must parse");
        assert_eq!(table["claude-sonnet-4-6"].price.input_per_million, 9.0);
        assert_eq!(table["claude-sonnet-4-6"].price.cache_write_per_million, 3.75);
        assert_eq!(table["claude-sonnet-4-6"].convention, BillingConvention::Anthropic);

        let mut usage = usage_for("my-fine-tune", 1_000_000, 0, 0, 0);
        compute_usage_cost(&mut usage, &table);
        assert!((usage.cost_usd - 1.0).abs() < 1e-9);
        assert!(usage.priced);
    }

    #[test]
    fn usage_totals_group_by_project_slot_and_date() {
        let table = builtin_price_table();
        let mut anthropic_call = usage_for("claude-sonnet-4-6", 1_000_000, 1_000_000, 1_000_000, 1_000_000);
        anthropic_call.project_id = "project-a".to_string();
        anthropic_call.task_slot = "slot-1".to_string();
        anthropic_call.recorded_at = "2026-12-31T10:00:00Z".to_string();

        let mut openai_call = usage_for("gpt-4.1", 1_000_000, 0, 400_000, 0);
        openai_call.project_id = "project-a".to_string();
        openai_call.task_slot = "slot-1".to_string();
        openai_call.recorded_at = "2026-12-31T18:30:00Z".to_string();

        let mut other_slot_call = usage_for("deepseek-chat", 1_000_000, 1_000_000, 900_000, 0);
        other_slot_call.project_id = "project-a".to_string();
        other_slot_call.task_slot = "slot-2".to_string();
        other_slot_call.recorded_at = "2026-12-31T19:00:00Z".to_string();

        let totals = compute_usage_totals(&[anthropic_call, openai_call, other_slot_call], &table);
        assert_eq!(totals.len(), 2);

        let first_group = &totals[&UsageGroupKey {
            project_id: "project-a".to_string(),
            task_slot: "slot-1".to_string(),
            date: "2026-12-31".to_string(),
        }];
        assert_eq!(first_group.call_count, 2);
        assert_eq!(first_group.input_tokens, 2_000_000);
        assert_eq!(first_group.output_tokens, 1_000_000);
        assert_eq!(first_group.cache_write_tokens, 1_000_000);
        assert_eq!(first_group.cache_read_tokens, 1_400_000);
        assert!((first_group.cost_usd - 23.45).abs() < 1e-9);
        assert_eq!(first_group.unpriced_calls, 0);

        let second_group = &totals[&UsageGroupKey {
            project_id: "project-a".to_string(),
            task_slot: "slot-2".to_string(),
            date: "2026-12-31".to_string(),
        }];
        assert!((second_group.cost_usd - 0.4732).abs() < 1e-9);
    }

    #[test]
    fn usage_totals_counts_unpriced_calls_without_fabricating_cost() {
        let table = builtin_price_table();
        let mut local_call = usage_for("some-local-gguf", 100_000, 50_000, 0, 0);
        local_call.project_id = "project-b".to_string();
        local_call.task_slot = "slot-1".to_string();
        local_call.recorded_at = "2026-12-30T08:15:00Z".to_string();

        let totals = compute_usage_totals(&[local_call], &table);
        let group = &totals[&UsageGroupKey {
            project_id: "project-b".to_string(),
            task_slot: "slot-1".to_string(),
            date: "2026-12-30".to_string(),
        }];
        assert_eq!(group.call_count, 1);
        assert_eq!(group.input_tokens, 100_000);
        assert_eq!(group.output_tokens, 50_000);
        assert_eq!(group.cost_usd, 0.0);
        assert_eq!(group.unpriced_calls, 1);
    }
}
