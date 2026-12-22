//! DeepSeek Provider
//!
//! API 与 OpenAI 兼容（POST /chat/completions），复用 [`super::openai::OpenAIProvider`]。
//! 官方 Base URL 为 `https://api.deepseek.com`（不带 `/v1`）。

use async_trait::async_trait;
use serde_json::Value;

use super::Provider;
use crate::{error::AppResult, protocol::ChatCompletionRequest, protocol::ChatCompletionResponse};

pub struct DeepSeekProvider {
    inner: super::openai::OpenAIProvider,
}

impl DeepSeekProvider {
    pub fn new(api_key: &str, base_url: &str) -> Self {
        Self {
            inner: super::openai::OpenAIProvider::new(api_key, base_url),
        }
    }
}

#[async_trait]
impl Provider for DeepSeekProvider {
    async fn call(
        &self,
        client: &reqwest::Client,
        request: &ChatCompletionRequest,
        stream: bool,
    ) -> AppResult<reqwest::Response> {
        self.inner.call(client, request, stream).await
    }

    fn convert_response(&self, model: &str, body: &Value) -> ChatCompletionResponse {
        self.inner.convert_response(model, body)
    }
}
