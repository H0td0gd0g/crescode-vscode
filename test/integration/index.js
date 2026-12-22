// Runs inside a real VS Code, against a real Crescode. See test/integration.sh.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const vscode = require('vscode');

const url = process.env.CRESCODE_URL;
let token;
const api = async (path, method = 'GET', body) => {
  const response = await fetch(`${url}/api${path.startsWith('/auth') ? '' : '/projects'}${path}`, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  assert.ok(response.ok, `${method} ${path}: ${response.status}`);
  return response.status === 204 ? undefined : response.json();
};
async function until(what, check) {
  for (let end = Date.now() + 10000; ; await new Promise((r) => setTimeout(r, 100))) {
    if (await check()) return;
    if (Date.now() > end) assert.fail(`timed out: ${what}`);
  }
}

exports.run = async () => {
  const id = () => crypto.randomUUID();
  const file = (name) => ({ id: id(), name, x: 0, y: 0, width: 232, height: 96 });
  const fn = (f, name, status, y) => ({ id: id(), fileId: f.id, name, status, x: 12, y, updatedAt: '2026-01-01T00:00:00Z' });
  const [auth, user, none] = [file('api/auth.py'), file('src/../user.cpp'), file('missing.py')];
  const functions = [fn(auth, 'logout', 'done', 92), fn(auth, 'login', 'todo', 48), fn(auth, 'refresh', 'done', 136),
    fn(user, 'User.save', 'in_progress', 48), fn(none, 'x', 'on_hold', 48)];
  const password = 'correct horse';
  await api('/auth/enable', 'POST', { password });
  token = (await api('/auth/login', 'POST', { password, token: true })).token;
  const { project } = await api('/import', 'POST', { name: 'Auth service', design: { files: [auth, user, none], functions, calls: [] } });

  const config = vscode.workspace.getConfiguration('crescode');
  await config.update('url', url, vscode.ConfigurationTarget.Global);
  const extension = vscode.extensions.getExtension('h0td0gd0g.crescode');
  const { tree, view, refresh, setProject } = await extension.activate();
  await setProject(project.id);
  await vscode.commands.executeCommand('crescode.design.focus');
  await refresh(true);
  assert.equal(tree.items.length, 0); // locked
  // Tests cannot type into the input box, so the answer is given in its place.
  const real = vscode.window.showInputBox;
  const answer = async (text) => {
    let options;
    vscode.window.showInputBox = async (o) => ((options = o), text);
    await vscode.commands.executeCommand('crescode.login');
    vscode.window.showInputBox = real;
    assert.equal(options.password, true); // shown as dots
  };
  void answer('wrong password');
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(tree.items.length, 0);
  await vscode.commands.executeCommand('notifications.clearAll');
  await answer(password);
  const row = (name) => tree.items.flatMap((f) => f.functions).find((f) => f.fn.name === name);
  await until('the design', () => row('login'));

  // Rows: order, status, and what is missing from the code.
  assert.deepEqual(tree.items[0].functions.map((f) => f.fn.name), ['login', 'logout', 'refresh']);
  assert.match(view.description, /^Auth service {2}2\/5 {2}40%$/);
  const text = (name) => tree.getTreeItem(row(name));
  const missing = vscode.l10n.t('not in code');
  assert.ok(!text('login').description.includes(missing));
  assert.ok(text('refresh').description.includes(missing));
  assert.equal(text('refresh').iconPath.id, 'warning');
  assert.ok(tree.getTreeItem(tree.items[2]).description.includes(vscode.l10n.t('no such file')));
  if (process.env.SHOT) {
    await vscode.commands.executeCommand('crescode.goToCode', row('login'));
    await new Promise((r) => setTimeout(r, 2500));
    execFileSync('sh', ['-c', process.env.SHOT]);
  }

  // Jumping.
  for (const [name, path, line] of [['logout', 'auth.py', 4], ['User.save', 'user.cpp', 2]]) {
    await vscode.commands.executeCommand('crescode.goToCode', row(name));
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor.document.fileName.endsWith(path));
    assert.equal(editor.selection.active.line, line);
  }

  // A status set here is saved, and nothing else changes.
  const before = (await api(`/${project.id}`)).design;
  const done = vscode.commands.executeCommand('crescode.setStatus', row('login'));
  await new Promise((r) => setTimeout(r, 500));
  for (const command of ['selectNext', 'selectNext']) await vscode.commands.executeCommand(`workbench.action.quickOpen${command[0].toUpperCase()}${command.slice(1)}`);
  await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
  await done;
  const after = (await api(`/${project.id}`)).design;
  const [was, is] = [before, after].map((d) => d.functions.find((f) => f.name === 'login'));
  assert.notEqual(is.status, was.status);
  assert.equal(row('login').fn.status, is.status);
  assert.deepEqual({ ...is, status: 0, updatedAt: 0 }, { ...was, status: 0, updatedAt: 0 });
  assert.deepEqual(after.functions.filter((f) => f.name !== 'login'), before.functions.filter((f) => f.name !== 'login'));

  // Changes made in the browser arrive by themselves, and so does new code.
  await api(`/${project.id}/functions/${row('User.save').fn.id}`, 'PATCH', { status: 'done' });
  await until('a change from the browser', () => row('User.save').fn.status === 'done');
  const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'api/auth.py');
  const edit = new vscode.WorkspaceEdit();
  edit.insert(uri, new vscode.Position(0, 0), 'def refresh():\n    pass\n\n\n');
  await vscode.workspace.applyEdit(edit);
  await (await vscode.workspace.openTextDocument(uri)).save();
  await until('new code', () => row('refresh').position);

  // Logging out closes the view, and logging in brings the same project back.
  await vscode.commands.executeCommand('crescode.logout');
  assert.equal(tree.items.length, 0);
  await answer(password);
  assert.equal(tree.items.length, 3);

  // A deleted project and a server that is away leave the view usable.
  await api(`/${project.id}`, 'DELETE');
  await refresh(true);
  assert.equal(tree.items.length, 0);
  for (const bad of ['http://127.0.0.1:9', 'https://example.com']) {
    await config.update('url', bad, vscode.ConfigurationTarget.Global);
    await refresh(true);
    assert.equal(tree.items.length, 0);
  }
  console.log('INTEGRATION PASSED');
};
