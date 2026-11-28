# @qatjs/vault

Device-encrypted, server-blind stores for Qat: store({ persist: 'vault' }) kept as AES-256-GCM ciphertext, its key from a passkey (WebAuthn PRF), a 12-word recovery code or a passphrase. WebCrypto only.

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/vault@next
```

## Documentation

- [docs/vault.md](https://github.com/Saidaliyev7/qat/blob/main/docs/vault.md)

MIT licensed.
