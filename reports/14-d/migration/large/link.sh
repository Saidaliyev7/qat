#!/bin/sh
# link a migrated app's qat and @qat/* dependencies to the workspace packages
Q=/Users/saidaliyev/Desktop/qat; D=$1
mkdir -p $D/node_modules/@qat
for p in $(node -e "const p=require('$D/package.json');console.log(Object.keys({...p.dependencies,...p.devDependencies}).filter(k=>k==='qat'||k.startsWith('@qat/')).join(' '))"); do
  case $p in qat) ln -sfn $Q/packages/qat $D/node_modules/qat;; @qat/core) ln -sfn $Q/packages/qat $D/node_modules/@qat/core;; @qat/*) ln -sfn $Q/packages/${p#@qat/} $D/node_modules/$p;; esac
done
