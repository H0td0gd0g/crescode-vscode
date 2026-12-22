export const STATUSES = ['todo', 'in_progress', 'done', 'on_hold'] as const;
export type Status = (typeof STATUSES)[number];

export interface Project {
  id: string;
  name: string;
  revision: number;
}
export interface ProjectSummary extends Project {
  counts: Record<Status, number>;
}
export interface DesignFile {
  id: string;
  name: string;
}
export interface DesignFunction {
  id: string;
  fileId: string;
  name: string;
  status: Status;
  role: string;
  x: number;
  y: number;
}
export interface Design {
  files: DesignFile[];
  functions: DesignFunction[];
}

/** `code` is Crescode's own error code, or OFFLINE, or BAD_URL. */
export class CrescodeError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

/** Designs stay on this computer, so any other host is refused. */
export function baseUrl(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new CrescodeError('BAD_URL');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'http:' || !local || url.username || url.password) throw new CrescodeError('BAD_URL');
  return url.origin;
}

export class Client {
  constructor(
    private readonly address: () => string,
    private readonly token: () => Promise<string | undefined>,
  ) {}

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const url = `${baseUrl(this.address())}/api${path}`;
    const token = await this.token();
    let response: Response;
    let json: any;
    try {
      response = await fetch(url, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      json = await response.json();
    } catch {
      throw new CrescodeError('OFFLINE'); // or something else is listening there
    }
    if (!response.ok) throw new CrescodeError(json?.error?.code ?? 'REQUEST_FAILED');
    return json as T;
  }

  /** The password is only sent, never kept; the token stands in for it afterwards. */
  login = async (password: string) =>
    (await this.request<{ token: string }>('/auth/login', 'POST', { password, token: true })).token;
  logout = () => this.request<unknown>('/auth/logout', 'POST', {});
  list = () => this.request<ProjectSummary[]>('/projects');
  get = (id: string) => this.request<{ project: Project; design: Design }>(`/projects/${encodeURIComponent(id)}`);
  info = (id: string) => this.request<Project>(`/projects/${encodeURIComponent(id)}/info`);
  setStatus = (id: string, functionId: string, status: Status) =>
    this.request<Project>(`/projects/${encodeURIComponent(id)}/functions/${encodeURIComponent(functionId)}`, 'PATCH', { status });
}
