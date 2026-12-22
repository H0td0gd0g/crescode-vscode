# Crescode for VS Code

[日本語](README.ja.md)

Shows your [Crescode](https://github.com/H0td0gd0g/crescode) design beside the code.

- Lists files and functions with their status and completion
- Jumps to a function's definition when you click it
- Saves a status to Crescode when you change it with the pencil. Changes in the browser arrive within seconds
- Shows "not in code" for functions that are only in the design, with a warning if they are marked as done

## Use it

1. Start Crescode (a recent version)
2. Install [`crescode-0.2.1.vsix`](https://github.com/CrescodePlugins/crescode-vscode/releases/latest): `code --install-extension crescode-0.2.1.vsix`
3. Open your code folder and click the moon on the left edge
4. Choose the project. If you use a password in Crescode, log in first

The project is remembered for each folder. If you changed the port, set `crescode.url`.

## How functions are found

The extension reads the code as text, using the file name (`api/auth.py`) and function name (`login`, `User.save`, `User::save`) in the design.
It knows Python, C, C++, JavaScript, TypeScript, Java, C#, Go, Rust, Kotlin, Swift, Ruby, PHP, Lua, Dart and shell.
In other languages it goes to the first line that contains the name.

Functions made by macros or written in unusual ways may not be found.

## Network

It talks only to Crescode on this computer (`localhost` or `127.0.0.1`). Your code is not sent anywhere.
The password is not stored. Only a connection token is, in the secret storage of VS Code.

## Development

You need Node.js 22 or later.

```sh
npm install
npm test                  # unit tests
test/integration.sh       # a real VS Code and Crescode (needs Docker and xvfb)
npm run package           # makes the VSIX
```

## License

[Apache License 2.0](LICENSE)
