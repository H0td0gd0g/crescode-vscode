import * as vscode from 'vscode';
import type { Design, DesignFile, DesignFunction, Status } from './client';
import { locate, relativePath, type Position } from './locate';

export interface FunctionItem {
  kind: 'function';
  fn: DesignFunction;
  file: FileItem;
  position?: Position;
}
export interface FileItem {
  kind: 'file';
  file: DesignFile;
  uri?: vscode.Uri;
  functions: FunctionItem[];
}
export type Item = FileItem | FunctionItem;

const ICONS: Record<Status, [string, string]> = {
  todo: ['circle-large-outline', 'descriptionForeground'],
  in_progress: ['play-circle', 'charts.yellow'],
  done: ['pass', 'charts.green'],
  on_hold: ['stop-circle', 'charts.red'],
};
export const icon = (status: Status) => new vscode.ThemeIcon(ICONS[status][0], new vscode.ThemeColor(ICONS[status][1]));

export function statusText(status: Status): string {
  switch (status) {
    case 'todo': return vscode.l10n.t('To do');
    case 'in_progress': return vscode.l10n.t('In progress');
    case 'done': return vscode.l10n.t('Done');
    case 'on_hold': return vscode.l10n.t('On hold');
  }
}

/** Never 100% while something is unfinished, like in the app. */
export function progressText(functions: DesignFunction[]): string {
  const done = functions.filter((f) => f.status === 'done').length;
  if (functions.length === 0) return '0/0';
  const percent = Math.round((done / functions.length) * 100);
  return `${done}/${functions.length}  ${done < functions.length ? Math.min(99, percent) : 100}%`;
}

const EXCLUDED = '**/{node_modules,.git,.venv,venv,__pycache__,dist,build,out,target}/**';
const MAX_BYTES = 2_000_000;
const glob = (path: string) => path.replace(/[[\]{}*?]/g, (c) => `[${c}]`);

async function findFile(name: string): Promise<vscode.Uri | undefined> {
  const path = relativePath(name);
  if (!path) return undefined;
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const uri = vscode.Uri.joinPath(folder.uri, path);
    const stat = await vscode.workspace.fs.stat(uri).then((s) => s, () => undefined);
    if (stat && stat.type & vscode.FileType.File) return uri;
  }
  // The design may start below the opened folder, or leave the extension out.
  const pattern = /\.[^./]+$/.test(path) ? glob(path) : `${glob(path)}.*`;
  const found = await vscode.workspace.findFiles(`**/${pattern}`, EXCLUDED, 20);
  return found.sort((a, b) => a.path.length - b.path.length || (a.path < b.path ? -1 : 1))[0];
}

export async function readText(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  try {
    const { size } = await vscode.workspace.fs.stat(uri);
    return size > MAX_BYTES ? '' : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return ''; // deleted a moment ago
  }
}

/** Matches the design with the code in the opened folder. */
export async function buildItems(design: Design): Promise<FileItem[]> {
  return Promise.all(
    design.files.map(async (file) => {
      const uri = await findFile(file.name);
      const text = uri ? await readText(uri) : '';
      const item: FileItem = { kind: 'file', file, uri, functions: [] };
      item.functions = design.functions
        .filter((f) => f.fileId === file.id)
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((fn) => ({ kind: 'function', fn, file: item, position: uri && locate(text, uri.path, fn.name) }));
      return item;
    }),
  );
}

export class DesignTree implements vscode.TreeDataProvider<Item> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  items: FileItem[] = [];

  show(items: FileItem[]) {
    this.items = items;
    this.changed.fire();
  }

  getChildren(item?: Item): Item[] {
    if (!item) return this.items;
    return item.kind === 'file' ? item.functions : [];
  }

  getParent(item: Item): Item | undefined {
    return item.kind === 'function' ? item.file : undefined;
  }

  getTreeItem(item: Item): vscode.TreeItem {
    if (item.kind === 'file') {
      const row = new vscode.TreeItem(item.file.name, vscode.TreeItemCollapsibleState.Expanded);
      row.id = item.file.id;
      const progress = progressText(item.functions.map((f) => f.fn));
      row.description = item.uri ? progress : `${progress}  ${vscode.l10n.t('no such file')}`;
      row.iconPath = new vscode.ThemeIcon('file-code');
      row.contextValue = 'file';
      return row;
    }
    const { fn, position } = item;
    const row = new vscode.TreeItem(fn.name);
    row.id = fn.id;
    const status = statusText(fn.status);
    row.description = position ? status : `${status}  ${vscode.l10n.t('not in code')}`;
    // Marked as done, but there is nothing to show for it.
    row.iconPath = fn.status === 'done' && !position
      ? new vscode.ThemeIcon('warning', new vscode.ThemeColor('list.warningForeground'))
      : icon(fn.status);
    row.tooltip = [fn.name, row.description, fn.role].filter(Boolean).join('\n');
    row.contextValue = 'function';
    row.command = { command: 'crescode.goToCode', title: '', arguments: [item] };
    return row;
  }
}
