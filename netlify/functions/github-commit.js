// netlify/functions/github-commit.js
// Uses Netlify Environment Secrets:
//   GITHUB_TOKEN  (Fine-grained PAT with Contents: Read & Write)
//   GITHUB_OWNER  (default: PriyanshuSingh120)
//   GITHUB_REPO   (default: cineview)
//   GITHUB_BRANCH (default: main)

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  const token = process.env.GITHUB_TOKEN;
  const owner = process.env.GITHUB_OWNER || 'PriyanshuSingh120';
  const repo = process.env.GITHUB_REPO || 'cineview';
  const branch = process.env.GITHUB_BRANCH || 'main';

  if (!token) {
    return { statusCode: 500, body: JSON.stringify({ error: 'GITHUB_TOKEN env secret is not configured' }) };
  }

  try {
    const { id, entry, filePath = 'newplayer/player.js' } = JSON.parse(event.body || '{}');
    if (!id || !entry || !entry.title || !entry.src) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Missing id, entry.title, or entry.src' }) };
    }

    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;
    const getRes = await fetch(`${apiUrl}?ref=${branch}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (!getRes.ok) {
      return { statusCode: getRes.status, body: JSON.stringify({ error: `GitHub GET failed: ${getRes.status}` }) };
    }

    const fileData = await getRes.json();
    const content = Buffer.from(fileData.content, 'base64').toString('utf8');

    const dbMarker = 'movieDatabase = {';
    const idx = content.indexOf(dbMarker);
    if (idx === -1) {
      return { statusCode: 422, body: JSON.stringify({ error: 'movieDatabase marker not found in player.js' }) };
    }

    const insertPos = idx + dbMarker.length;
    const entryLine = `\n    ${JSON.stringify(id)}: ${JSON.stringify(entry, null, 4)},`;
    const updatedContent = content.slice(0, insertPos) + entryLine + content.slice(insertPos);

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: `chore(cineview): add ${entry.title}${entry.download ? ' (with download)' : ''}`,
        content: Buffer.from(updatedContent, 'utf8').toString('base64'),
        sha: fileData.sha,
        branch
      })
    });

    if (!putRes.ok) {
      const errText = await putRes.text();
      return { statusCode: putRes.status, body: JSON.stringify({ error: errText }) };
    }

    const result = await putRes.json();
    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: true,
        commitSha: result.commit?.sha?.slice(0, 7) || null
      })
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
