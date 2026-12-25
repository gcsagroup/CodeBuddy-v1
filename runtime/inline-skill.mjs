export function isInlineSkillToken(name, token) {
  // Only the complete localized SkillManager prefix may replace visible text.
  // Unknown formats stay readable, including when replaying older sessions.
  return typeof name === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) &&
    (token === 'Use the ' + name + ' skill to:' || token === '使用 ' + name + ' 技能：');
}
