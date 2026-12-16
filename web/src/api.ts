import type {
  Folder,
  HealthInfo,
  ImportResult,
  Snippet,
  SnippetCreateInput,
  SnippetUpdateInput,
  Tag,
} from './types'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  })
  if (!res.ok) {
    let msg = res.statusText
    try {
      const data = await res.json()
      if (data?.error) msg = data.error
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg || `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  health: () => request<HealthInfo>('/api/v1/health'),

  listFolders: () => request<Folder[]>('/api/v1/folders'),
  createFolder: (name: string, parentId?: string) =>
    request<Folder>('/api/v1/folders', {
      method: 'POST',
      body: JSON.stringify({ name, parentId: parentId || '' }),
    }),
  updateFolder: (id: string, data: { name?: string; parentId?: string }) =>
    request<Folder>(`/api/v1/folders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteFolder: (id: string) =>
    request<{ deleted: boolean }>(`/api/v1/folders/${id}`, { method: 'DELETE' }),

  listSnippets: (params: {
    q?: string
    folderId?: string
    tag?: string
    lang?: string
    favorite?: boolean
    deleted?: boolean
  }) => {
    const sp = new URLSearchParams()
    if (params.q) sp.set('q', params.q)
    if (params.folderId) sp.set('folder_id', params.folderId)
    if (params.tag) sp.set('tag', params.tag)
    if (params.lang) sp.set('lang', params.lang)
    if (params.favorite) sp.set('favorite', '1')
    if (params.deleted) sp.set('deleted', '1')
    const qs = sp.toString()
    return request<Snippet[]>(`/api/v1/snippets${qs ? `?${qs}` : ''}`)
  },

  getSnippet: (id: string) => request<Snippet>(`/api/v1/snippets/${id}`),

  createSnippet: (input: SnippetCreateInput) =>
    request<Snippet>('/api/v1/snippets', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateSnippet: (id: string, input: SnippetUpdateInput) =>
    request<Snippet>(`/api/v1/snippets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  deleteSnippet: (id: string, permanent = false) =>
    request<{ deleted: boolean }>(
      `/api/v1/snippets/${id}${permanent ? '?permanent=1' : ''}`,
      { method: 'DELETE' },
    ),

  restoreSnippet: (id: string) =>
    request<{ restored: boolean }>(`/api/v1/snippets/${id}/restore`, {
      method: 'POST',
    }),

  listTags: () => request<Tag[]>('/api/v1/tags'),
  deleteTag: (id: string) =>
    request<{ deleted: boolean }>(`/api/v1/tags/${id}`, { method: 'DELETE' }),

  importJSON: (rawJson: string) =>
    request<ImportResult>('/api/v1/import/json', {
      method: 'POST',
      body: rawJson,
    }),

  importMassCode: (rawJson: string) =>
    request<ImportResult>('/api/v1/import/masscode', {
      method: 'POST',
      body: rawJson,
    }),
}
