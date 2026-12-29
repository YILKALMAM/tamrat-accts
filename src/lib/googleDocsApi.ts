export interface GoogleDocSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
  owners?: Array<{ displayName?: string; emailAddress?: string }>;
}

export interface GoogleDocDetail {
  documentId: string;
  title: string;
  text: string;
  bodyEndIndex: number;
}

export class GoogleAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'GoogleAuthError';
    this.status = status;
  }
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    const errText = await res.text().catch(() => '');
    let msg = res.status === 401
      ? 'Google session expired. Please sign in again.'
      : 'Insufficient Google Docs permission. Please sign in again and approve access.';
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // keep default
    }
    throw new GoogleAuthError(msg, res.status);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let msg = `Google API request failed (${res.status}).`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // keep default
    }
    throw new Error(msg);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function extractParagraphText(paragraph: any): string {
  const elements = paragraph?.elements || [];
  let line = '';
  for (const el of elements) {
    if (el.textRun?.content) {
      line += el.textRun.content;
    }
  }
  return line;
}

function extractDocumentText(doc: any): { text: string; bodyEndIndex: number } {
  const content = doc?.body?.content || [];
  let text = '';
  let maxEndIndex = 1;

  for (const el of content) {
    if (typeof el.endIndex === 'number' && el.endIndex > maxEndIndex) {
      maxEndIndex = el.endIndex;
    }
    if (el.paragraph) {
      text += extractParagraphText(el.paragraph);
    } else if (el.table) {
      for (const row of el.table.tableRows || []) {
        const cellTexts: string[] = [];
        for (const cell of row.tableCells || []) {
          let cellText = '';
          for (const cEl of cell.content || []) {
            if (cEl.paragraph) cellText += extractParagraphText(cEl.paragraph);
          }
          cellTexts.push(cellText.trim());
        }
        text += `${cellTexts.join(' | ')}\n`;
      }
    }
  }

  return { text: text.replace(/\n$/, ''), bodyEndIndex: maxEndIndex };
}

export async function listGoogleDocs(
  accessToken: string,
  searchQuery = ''
): Promise<GoogleDocSummary[]> {
  const safeSearch = searchQuery.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const qParts = [
    "mimeType = 'application/vnd.google-apps.document'",
    'trashed = false',
  ];
  if (safeSearch) {
    qParts.push(`name contains '${safeSearch}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: '30',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime,webViewLink,owners(displayName,emailAddress))',
  });
  const data = await googleFetch<{ files?: GoogleDocSummary[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function getGoogleDoc(
  accessToken: string,
  documentId: string
): Promise<GoogleDocDetail> {
  const doc = await googleFetch<any>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken
  );
  const { text, bodyEndIndex } = extractDocumentText(doc);
  return {
    documentId: doc.documentId || documentId,
    title: doc.title || 'Untitled Document',
    text,
    bodyEndIndex,
  };
}

export async function createGoogleDoc(
  accessToken: string,
  title: string,
  initialContent = ''
): Promise<GoogleDocSummary> {
  const created = await googleFetch<any>('https://docs.googleapis.com/v1/documents', accessToken, {
    method: 'POST',
    body: JSON.stringify({ title: title.trim() || 'Untitled Document' }),
  });

  if (initialContent.trim()) {
    await googleFetch<any>(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(created.documentId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: initialContent,
              },
            },
          ],
        }),
      }
    );
  }

  return {
    id: created.documentId,
    name: created.title,
    modifiedTime: new Date().toISOString(),
    webViewLink: `https://docs.google.com/document/d/${created.documentId}/edit`,
  };
}

export async function replaceGoogleDocContent(
  accessToken: string,
  documentId: string,
  newContent: string
): Promise<void> {
  // Fetch latest endIndex so we never delete the mandatory trailing newline
  const current = await getGoogleDoc(accessToken, documentId);
  const deleteEnd = Math.max(1, current.bodyEndIndex - 1);
  const requests: any[] = [];

  if (deleteEnd > 1) {
    requests.push({
      deleteContentRange: {
        range: { startIndex: 1, endIndex: deleteEnd },
      },
    });
  }
  if (newContent.length > 0) {
    requests.push({
      insertText: {
        location: { index: 1 },
        text: newContent,
      },
    });
  }

  if (requests.length === 0) return;

  await googleFetch<any>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );
}

export async function trashGoogleDoc(accessToken: string, documentId: string): Promise<void> {
  await googleFetch<any>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(documentId)}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify({ trashed: true }),
    }
  );
}
