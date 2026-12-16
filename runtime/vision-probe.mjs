import { randomInt } from 'node:crypto';
import { createRequire } from 'node:module';

// Keep the answer out of the request text, image metadata and file names.
export async function visionChallenge() {
  const sharp = createRequire(new URL('./harness/package.json', import.meta.url))('sharp');
  const answer = String(randomInt(1000, 10000));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="448" height="224">
    <rect width="100%" height="100%" fill="white"/>
    <text x="224" y="165" text-anchor="middle" font-family="sans-serif"
      font-size="144" font-weight="bold" fill="black">${answer}</text>
  </svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return { answer, url: 'data:image/png;base64,' + png.toString('base64') };
}

export function visionRequest(model, url, completion, reasoning) {
  const text = 'Read the four digits shown in the image. Reply with just those digits, no other text. If you cannot see them, reply UNKNOWN.';
  const common = { model, stream: false, ...reasoning };
  if (completion.pathname.endsWith('/responses')) {
    return { ...common, store: false, max_output_tokens: 128, input: [{ role: 'user', content: [
      { type: 'input_text', text }, { type: 'input_image', image_url: url },
    ] }] };
  }
  return { ...common, [completion.origin === 'https://api.openai.com' ? 'max_completion_tokens' : 'max_tokens']: 128,
    messages: [{ role: 'user', content: [
      { type: 'text', text }, { type: 'image_url', image_url: { url } },
    ] }] };
}

export function matchesVisionAnswer(body, responses, answer) {
  let text;
  if (responses) {
    if (body.status && body.status !== 'completed') return false;
    const outputs = Array.isArray(body.output) ? body.output : [];
    text = body.output_text ?? outputs.filter(item => item?.type === 'message' && item.role === 'assistant')
      .flatMap(item => Array.isArray(item.content) ? item.content : [])
      .filter(part => part?.type === 'output_text').map(part => part.text).join('');
  } else {
    const choice = body.choices?.[0];
    if (choice?.finish_reason && choice.finish_reason !== 'stop') return false;
    text = choice?.message?.content;
  }
  return typeof text === 'string' && text.normalize('NFKC').replace(/\s/g, '') === answer;
}

export function visionFailure(error) {
  const { code, httpStatus, networkCode, upstreamCode } = error?.data ?? {};
  if (code === 'custom_provider_network_permission_required') return 'permission';
  if (httpStatus === 401 || httpStatus === 403 || code === 'custom_provider_api_key_required' ||
      error?.code === 'KEYCHAIN_ACCESS_UNAVAILABLE') return 'credentials';
  if (httpStatus === 402 || httpStatus === 429 || upstreamCode === 'insufficient_quota') return 'quota';
  if (networkCode === 'ETIMEDOUT' || httpStatus === 408 || httpStatus === 504) return 'timeout';
  if ([400, 415, 422].includes(httpStatus) &&
      ['image_input_not_supported', 'unsupported_image_input', 'unsupported_image', 'vision_not_supported', 'unsupported_modality'].includes(upstreamCode))
    return 'unsupported';
  if (code === 'custom_provider_endpoint_unreachable') return 'unreachable';
  return 'failed';
}
