import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill';

export const name = 'codebuddy-comfyui-skill';
export const inject = ['skills'];

export function apply(ctx) {
  const candidate = {
    name: 'comfyui',
    description: 'ComfyUI 生图和图片编辑：选择已保存图片工作流，等待并交付产物。ComfyUI image generation and editing.',
    invocation: { modelInvocable: true, userInvocable: true }, provider: name, source: 'bundled', rank: BUNDLED_SKILL_RANK,
    resourceBase: { kind: 'directory', path: fileURLToPath(new URL('./skills/comfyui/', import.meta.url)) },
  };
  ctx.skills.registerProvider(() => ({
    name, list: async () => [candidate],
    async get(entry, options) {
      const { rank: _rank, ...summary } = entry;
      return { ...summary, content: await readFile(new URL('./skills/comfyui/SKILL.md', import.meta.url), { encoding: 'utf8', signal: options.signal }) };
    },
  }));
}
