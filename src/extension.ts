import * as vscode from 'vscode';
import { baseUrl, Client, CrescodeError, STATUSES, type Design, type Project } from './client';
import { locate } from './locate';
import { buildItems, DesignTree, icon, progressText, readText, statusText, type FunctionItem } from './tree';

const PROJECT = 'crescode.project';
const CHECK_EVERY = 3000;
const CODE_DELAY = 500;

type State = 'offline' | 'signedOut' | 'badUrl' | 'choose' | 'empty' | 'ready';

const address = () => vscode.workspace.getConfiguration('crescode').get<string>('url', '');
const codeOf = (error: unknown) => (error instanceof CrescodeError ? error.code : 'REQUEST_FAILED');

export function activate(context: vscode.ExtensionContext) {
  // One token for each address, so that it is never sent to another program on this computer.
  const tokenKey = () => `crescode.token ${baseUrl(address())}`;
  const client = new Client(address, async () => context.secrets.get(tokenKey()));
  const tree = new DesignTree();
  const view = vscode.window.createTreeView('crescode.design', { treeDataProvider: tree, showCollapseAll: true });
  let shown: { project: Project; design: Design } | undefined;
  let lastTurn = 0;

  const setState = (state: State) => vscode.commands.executeCommand('setContext', 'crescode.state', state);

  async function show(state: State, next?: { project: Project; design: Design }, turn = ++lastTurn) {
    const items = next ? await buildItems(next.design) : [];
    if (turn !== lastTurn) return; // something newer is on its way
    shown = next;
    tree.show(items);
    view.description = next && `${next.project.name}  ${progressText(next.design.functions)}`;
    await setState(state);
  }

  /** Reads the project again if it changed, or always when `force` is set. */
  async function refresh(force = false) {
    const id = context.workspaceState.get<string>(PROJECT);
    const turn = ++lastTurn;
    try {
      if (!id) {
        await client.list(); // so that a server that is down is reported first
        return await show('choose', undefined, turn);
      }
      if (!force && shown?.project.id === id) {
        const { revision, name } = await client.info(id);
        if (revision === shown.project.revision && name === shown.project.name) return;
      }
      const next = await client.get(id);
      await show(next.design.files.length ? 'ready' : 'empty', next, turn);
    } catch (error) {
      if (turn !== lastTurn) return;
      const code = codeOf(error);
      if (code === 'PROJECT_NOT_FOUND') {
        await context.workspaceState.update(PROJECT, undefined);
        return show('choose', undefined, turn);
      }
      await show(code === 'BAD_URL' ? 'badUrl' : code === 'NOT_SIGNED_IN' ? 'signedOut' : 'offline', undefined, turn);
    }
  }

  const report = (error: unknown) => {
    const code = codeOf(error);
    const message =
      code === 'OFFLINE' || code === 'BAD_URL' ? vscode.l10n.t('Cannot connect to Crescode.')
      : code === 'NOT_SIGNED_IN' ? vscode.l10n.t('Log in to Crescode first.')
      : code === 'WRONG_PASSWORD' ? vscode.l10n.t('Wrong password.')
      : code === 'TOO_MANY_ATTEMPTS' ? vscode.l10n.t('Too many wrong passwords. Wait about 30 seconds and try again.')
      : code === 'PASSWORD_NOT_SET' ? vscode.l10n.t('No password is set. Open Crescode in the browser first.')
      : code === 'NOT_FOUND' ? vscode.l10n.t('This Crescode is too old. Update it to change statuses here.')
      : vscode.l10n.t('Could not change the status. The function may have been deleted.');
    void vscode.window.showErrorMessage(message);
  };

  async function login() {
    const password = await vscode.window.showInputBox({
      prompt: vscode.l10n.t('Crescode password'),
      password: true,
      ignoreFocusOut: true,
    });
    if (!password) return;
    try {
      await context.secrets.store(tokenKey(), await client.login(password));
    } catch (error) {
      return report(error);
    }
    await refresh(true);
  }

  async function logout() {
    await client.logout().catch(() => {}); // forgetting the token here is enough to log out
    await context.secrets.delete(tokenKey());
    await refresh(true);
  }

  async function selectProject() {
    let projects;
    try {
      projects = await client.list();
    } catch (error) {
      return report(error);
    }
    if (projects.length === 0) {
      return void vscode.window.showInformationMessage(vscode.l10n.t('There are no projects in Crescode.'));
    }
    const choice = await vscode.window.showQuickPick(
      projects.map((p) => {
        const total = STATUSES.reduce((sum, s) => sum + p.counts[s], 0);
        return { label: p.name, description: `${p.counts.done}/${total}`, id: p.id };
      }),
      { placeHolder: vscode.l10n.t('Choose the project that belongs to this folder') },
    );
    if (!choice) return;
    await context.workspaceState.update(PROJECT, choice.id);
    await refresh(true);
  }

  async function setStatus(item: FunctionItem) {
    if (!shown || !item) return;
    const projectId = shown.project.id;
    const choice = await vscode.window.showQuickPick(
      STATUSES.map((status) => ({ label: statusText(status), iconPath: icon(status), status, picked: status === item.fn.status })),
      { placeHolder: vscode.l10n.t('Status of {0}', item.fn.name) },
    );
    if (!choice || choice.status === item.fn.status) return;
    try {
      await client.setStatus(projectId, item.fn.id, choice.status);
    } catch (error) {
      report(error);
    }
    await refresh(true);
  }

  async function goToCode(item: FunctionItem) {
    if (!item) return;
    const { uri, file } = item.file;
    if (!uri) {
      return void vscode.window.showInformationMessage(vscode.l10n.t('{0} was not found in this folder.', file.name));
    }
    const position = locate(await readText(uri), uri.path, item.fn.name); // the code may have moved since
    const options: vscode.TextDocumentShowOptions = {};
    if (position) {
      const start = new vscode.Position(position.line, position.character);
      options.selection = new vscode.Range(start, start);
    } else {
      void vscode.window.showInformationMessage(vscode.l10n.t('{0} was not found in {1}.', item.fn.name, file.name));
    }
    await vscode.window.showTextDocument(uri, options);
  }

  async function openBrowser() {
    try {
      await vscode.env.openExternal(vscode.Uri.parse(baseUrl(address())));
    } catch (error) {
      report(error);
    }
  }

  // Code changes only need the design matched again, not read again.
  let codeTimer: NodeJS.Timeout | undefined;
  const codeChanged = () => {
    clearTimeout(codeTimer);
    codeTimer = setTimeout(() => {
      if (view.visible && shown) void show(shown.design.files.length ? 'ready' : 'empty', shown);
    }, CODE_DELAY);
  };
  const timer = setInterval(() => {
    if (view.visible) void refresh();
  }, CHECK_EVERY);

  context.subscriptions.push(
    view,
    { dispose: () => { clearInterval(timer); clearTimeout(codeTimer); } },
    vscode.commands.registerCommand('crescode.refresh', () => refresh(true)),
    vscode.commands.registerCommand('crescode.login', login),
    vscode.commands.registerCommand('crescode.logout', logout),
    vscode.commands.registerCommand('crescode.selectProject', selectProject),
    vscode.commands.registerCommand('crescode.setStatus', setStatus),
    vscode.commands.registerCommand('crescode.goToCode', goToCode),
    vscode.commands.registerCommand('crescode.openBrowser', openBrowser),
    view.onDidChangeVisibility(({ visible }) => { if (visible) void refresh(true); }),
    vscode.workspace.onDidSaveTextDocument(codeChanged),
    vscode.workspace.onDidCreateFiles(codeChanged),
    vscode.workspace.onDidDeleteFiles(codeChanged),
    vscode.workspace.onDidRenameFiles(codeChanged),
    vscode.workspace.onDidChangeWorkspaceFolders(codeChanged),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('crescode.url')) void refresh(true); }),
  );
  void refresh(true);
  return { tree, view, client, refresh, setProject: (id: string) => context.workspaceState.update(PROJECT, id) }; // for tests
}
