const assert = require('node:assert/strict');
const { test } = require('node:test');
const { baseUrl } = require('../out/client.js');
const { locate, relativePath } = require('../out/locate.js');

/** The line on which a function is found, counted from 1; 0 when it is not. */
const line = (file, name, text) => {
  const found = locate(text, file, name);
  if (!found) return 0;
  const own = name.split(/\.|::/).at(-1);
  assert.equal(text.split('\n')[found.line].slice(found.character).startsWith(own), true, `${name}: column`);
  return found.line + 1;
};

test('Python', () => {
  const code = `from x import login
# def login(): old
login()
async def login(a):
    relogin()

class User:
    def save(self):
        pass

class Other:
    def save(self): pass
    def only(self): pass

def 保存(): pass
`;
  assert.equal(line('a.py', 'login', code), 4);
  assert.equal(line('a.py', 'User.save', code), 8);
  assert.equal(line('a.py', 'Other.save', code), 12);
  assert.equal(line('a.py', 'User.only', code), 0);
  assert.equal(line('a.py', '保存', code), 15);
  assert.equal(line('a.py', 'relogin', code), 0);
  assert.equal(line('a.py', 'log', code), 0);
});

test('C and C++', () => {
  const code = `#include "x.h"
int add(int a, int b);
int late(int a,
         int b);
static int
  helper = add(1, 2);
void run() {
  return add(1, 2);
}
int add(int a,
        int b)
{
  if (add(a, b)) { }
  auto x = late(1, 2);
}
std::vector<int> User::names() const {
}
User::User(int id) : id(id) {
}
struct Node {
  int size() const { return n; }
  void later();
};
template <typename T> T *make(T value) noexcept { return 0; }
`;
  assert.equal(line('a.cpp', 'add', code), 10);
  assert.equal(line('a.cpp', 'late', code), 0);
  assert.equal(line('a.cpp', 'run', code), 7);
  assert.equal(line('a.cpp', 'User::names', code), 16);
  assert.equal(line('a.cpp', 'User.names', code), 16);
  assert.equal(line('a.cpp', 'User::User', code), 18);
  assert.equal(line('a.cpp', 'Node.size', code), 21);
  assert.equal(line('a.cpp', 'Node.later', code), 0);
  assert.equal(line('a.h', 'Node.later', code), 22);
  assert.equal(line('a.cpp', 'make', code), 24);
  assert.equal(line('a.h', 'late', code), 3);
});

test('JavaScript and TypeScript', () => {
  const code = `import { load } from './x';
load(() => { });
test('x', () => { load(1); });
export async function load<T>(a: T): Promise<T> {
}
export const save = async (x) => { };
class Store {
  private open(id: string): void {
  }
  close = () => { };
}
if (check(1)) { }
`;
  assert.equal(line('a.ts', 'load', code), 4);
  assert.equal(line('a.ts', 'save', code), 6);
  assert.equal(line('a.ts', 'Store.open', code), 8);
  assert.equal(line('a.ts', 'Store.close', code), 10);
  assert.equal(line('a.ts', 'check', code), 0);
  assert.equal(line('a.ts', 'test', code), 0);
});

test('other languages', () => {
  assert.equal(line('a.go', 'Save', 'Save()\nfunc (u *User) Save() {'), 2);
  assert.equal(line('a.go', 'User.Save', 'func (o *Other) Save() {\nfunc (u *User) Save() {'), 2);
  assert.equal(line('a.rs', 'User.save', 'fn save() {}\nimpl User {\n    pub fn save(&self) {}\n}'), 3);
  assert.equal(line('A.java', 'A.run', 'class A {\n  void go() { run(); }\n  public void run() throws X {\n  }\n}'), 3);
  assert.equal(line('a.kt', 'run', 'run()\nprivate fun run() {'), 2);
  assert.equal(line('a.sh', 'build', 'build\nbuild() {'), 2);
  assert.equal(line('Makefile', 'build', 'all:\nbuild: x'), 2);
});

test('odd names and huge lines do no harm', () => {
  assert.equal(locate('x', 'a.py', ''), undefined);
  assert.equal(locate('x', 'a.py', '...'), undefined);
  assert.equal(locate('a(b', 'a.c', 'a(b['), undefined);
  const start = Date.now();
  locate(`${'a '.repeat(200000)}(`, 'a.cpp', 'zz');
  locate(`${'f('.repeat(100000)}`, 'a.ts', 'f');
  locate(`class ${'x '.repeat(50000)}`, 'a.ts', 'User.save');
  assert.ok(Date.now() - start < 2000, `took ${Date.now() - start} ms`);
});

test('paths stay inside the folder, and addresses on this computer', () => {
  assert.equal(relativePath('../../etc/passwd'), 'etc/passwd');
  assert.equal(relativePath('./src/../user.cpp'), 'user.cpp');
  assert.equal(relativePath('C:\\src\\a.py'), 'src/a.py');
  assert.equal(baseUrl('http://localhost:9000/x'), 'http://localhost:9000');
  for (const bad of ['', 'x', 'https://example.com', 'http://localhost.example.com', 'http://localhost@example.com', 'file:///etc']) {
    assert.throws(() => baseUrl(bad), /BAD_URL/, bad);
  }
});

test('both languages have the same texts', () => {
  const [en, ja] = ['../package.nls.json', '../package.nls.ja.json'].map((f) => require(f));
  assert.deepEqual(Object.keys(en), Object.keys(ja));
  const used = JSON.stringify(require('../package.json')).match(/(?<=%)[a-zA-Z.]+(?=%)/g);
  for (const key of used) assert.ok(en[key], key);
  const { readFileSync } = require('node:fs');
  const code = ['extension', 'tree'].map((f) => readFileSync(`${__dirname}/../src/${f}.ts`, 'utf8')).join();
  const texts = [...code.matchAll(/l10n\.t\('([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(texts)].sort(), Object.keys(require('../l10n/bundle.l10n.ja.json')).sort());
});
