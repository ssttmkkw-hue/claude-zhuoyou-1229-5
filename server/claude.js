'use strict';
// 真的 Claude：官方 SDK，密钥只从环境变量 ANTHROPIC_API_KEY 读
const Anthropic = require('@anthropic-ai/sdk');
let client = null;
const fail = (code, cause) => Object.assign(new Error(code), { code, cause });

async function ask({ model, prompt, effort, signal }) {
  client ||= new Anthropic({ maxRetries: 1, timeout: 65e3 });
  let m;
  try {
    m = await client.beta.messages.stream({
      model, max_tokens: 8000, output_config: { effort }, messages: [{ role: 'user', content: prompt }],
      // 万一被安全规则误拦，同一次调用里自动换备用模型回答；小模型不支持这个参数
      ...(/haiku/.test(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    }, { signal }).finalMessage();
  } catch (e) { throw coded(e); }
  const text = m.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  if (m.stop_reason !== 'end_turn' || !text) throw fail('bad_answer', new Error('stop: ' + m.stop_reason));
  return { text, in: m.usage.input_tokens, out: m.usage.output_tokens };
}
function coded(e) {
  if (e instanceof Anthropic.APIUserAbortError) return fail('gone', e);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return fail('auth', e);
  if (e instanceof Anthropic.PaymentRequiredError || e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) return fail('billing', e);
  if (e instanceof Anthropic.RateLimitError) return fail('rate_limited', e);
  if (e instanceof Anthropic.NotFoundError) return fail('model', e);
  if (e instanceof Anthropic.APIConnectionTimeoutError) return fail('timeout', e);
  return fail('unavailable', e);
}
module.exports = { ask };
