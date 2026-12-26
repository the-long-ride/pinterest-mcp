const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

/** Returns the body of one version's section in CHANGELOG.md. */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex(
    (l) => l === '## ' + version || l.startsWith('## ' + version + ' '),
  );
  if (start < 0) throw new Error('CHANGELOG.md has no section for ' + version + '.');
  const length = lines.slice(start + 1).findIndex((l) => l.startsWith('## '));
  const body = lines
    .slice(start + 1, length < 0 ? undefined : start + 1 + length)
    .join('\n')
    .trim();
  if (!body) throw new Error('The CHANGELOG.md section for ' + version + ' is empty.');
  return body;
}

/** Commit authors as avatar and username cells, most commits first. Bots are left out. */
export function contributorsTable(commits) {
  const people = new Map();
  for (const { author } of commits) {
    if (!author?.login || author.type === 'Bot') continue;
    const person = people.get(author.login) ?? { ...author, count: 0 };
    person.count++;
    people.set(author.login, person);
  }
  if (!people.size) return '';
  const cells = [...people.values()]
    .sort((a, b) => b.count - a.count)
    .map(({ login, avatar_url }) => {
      const name = escapeHtml(login);
      const avatar = new URL(avatar_url);
      avatar.searchParams.set('s', '128');
      return `<td align="center"><a href="https://github.com/${name}"><img src="${escapeHtml(avatar.href)}" width="64" height="64" alt="${name}"><br>${name}</a></td>`;
    });
  const rows = [];
  for (let i = 0; i < cells.length; i += 6)
    rows.push('<tr>' + cells.slice(i, i + 6).join('') + '</tr>');
  return '<table>\n' + rows.join('\n') + '\n</table>';
}

export function releaseNotes({ name, version, repo, previousTag, changelog, commits }) {
  const contributors = contributorsTable(commits);
  return (
    [
      '## Install',
      `**npm:** [${name}@${version}](https://www.npmjs.com/package/${name}/v/${version})`,
      `\`\`\`sh\nnpm install -g ${name}@${version}\n\`\`\``,
      `Also on [GitHub Packages](https://github.com/${repo}/packages).`,
      '## Changelog',
      changelogSection(changelog, version),
      ...(contributors ? ['## Contributors', contributors] : []),
      previousTag
        ? `**All changes:** https://github.com/${repo}/compare/${previousTag}...v${version}`
        : `**All commits:** https://github.com/${repo}/commits/v${version}`,
    ].join('\n\n') + '\n'
  );
}
