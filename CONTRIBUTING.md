# Contributing to automata-whatsapp-server

Issues and pull requests are welcome in this repository:
<https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server>.

## Reporting a vulnerability

Do not open a public issue. Follow [SECURITY.md](./SECURITY.md).

## Reporting a bug

Search the [existing issues](https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server/issues)
first. Then open one with:

- the server version, or the image tag you run;
- steps to reproduce;
- what you expected and what happened;
- logs, with API keys, tokens and phone numbers removed.

This server is based on [Evolution API](https://github.com/evolution-foundation/evolution-api).
If the bug is in code this fork shares with Evolution API, it may be worth
reporting there too.

## Suggesting a feature

Open an issue describing the problem first, and wait for a reply before
starting on a large change.

## Submitting a pull request

1. Branch from `main` (`feat/*`, `fix/*`, `docs/*`, `chore/*`).
2. Add or update tests in `test/` for behaviour you change.
3. Run the repository's automated checks:

   ```bash
   npm run lint:check
   npm run test:run
   npm run build
   ```

4. Write commit messages in [Conventional Commits](https://www.conventionalcommits.org/)
   form (`fix: ...`, `feat: ...`); commitlint enforces it.
5. Open the pull request against `main`.

Setup and configuration are in [README.md](./README.md).

## License

By contributing, you agree that your contributions are licensed under the
terms in [LICENSE](./LICENSE). Trademarks are covered by
[TRADEMARKS.md](./TRADEMARKS.md).
