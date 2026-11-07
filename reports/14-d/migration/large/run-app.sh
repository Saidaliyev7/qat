#!/bin/sh
# run-app.sh <app> [install]: copy the pristine clone to <app>-qat (node_modules kept unless
# `install`), migrate --write-package, install what package.json now lists (the @qat packages
# linked from the workspace), compress. Logs in <app>-qat/steps.txt.
S=${WORK:?set WORK to a folder holding apps2/<app> (the clones) and link.sh}
A=$S/apps2
Q=/Users/saidaliyev/Desktop/qat
APP=$1
D=$A/$APP-qat
ms() { node -e 'console.log(Date.now())'; }
# (versions at least two weeks old; a network timeout retried)
npmi() { for i in 1 2 3; do npm install --before=2026-10-24 --ignore-scripts --legacy-peer-deps --no-audit --no-fund --loglevel=error && return 0; sleep 5; done; return 1; }
if [ "$2" = install ] || [ ! -d $D/node_modules ]; then
  rm -rf $D && rsync -a --exclude .git $A/$APP/ $D/
  t=$(ms); (cd $D && npmi > npm-orig.txt 2>&1); echo "npm install (original) exit $? $(( $(ms) - t )) ms" > $D/steps.txt
else
  mv $D/node_modules $A/.nm-$APP && rm -rf $D && rsync -a --exclude .git $A/$APP/ $D/ && mv $A/.nm-$APP $D/node_modules
  : > $D/steps.txt
fi
cd $D
t=$(ms); node $Q/packages/toolchain/bin/qat.js migrate . --write-package > migrate.txt 2>&1; echo "migrate exit $? $(( $(ms) - t )) ms" >> steps.txt
# what package.json now lists, installed (the @qat packages are the workspace's: not on npm)
cp package.json package.qat.json
node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));for(const t of ['dependencies','devDependencies'])for(const k of Object.keys(p[t]||{}))if(k==='qat'||k.startsWith('@qat/'))delete p[t][k];if(p.devDependencies?.['sass-embedded'])p.devDependencies['sass-embedded']='1.105.2';for(const [k,v] of Object.entries(JSON.parse(process.env.EXTRA||'{}')))p.dependencies[k]=v;fs.writeFileSync('package.json',JSON.stringify(p,null,2))"
t=$(ms); npmi > npm.txt 2>&1; echo "npm install exit $? $(( $(ms) - t )) ms" >> steps.txt
node -e "const fs=require('fs');const a=JSON.parse(fs.readFileSync('package.json'));const b=JSON.parse(fs.readFileSync('package.qat.json'));for(const k of Object.keys(JSON.parse(process.env.EXTRA||'{}')))b.dependencies[k]=a.dependencies[k];fs.writeFileSync('package.json',JSON.stringify(b,null,2)+'\n')"
rm package.qat.json
sh $S/link.sh $D
t=$(ms); node $Q/packages/toolchain/bin/qat.js check > check.txt 2>&1; echo "check exit $? $(( $(ms) - t )) ms: $(tail -1 check.txt)" >> steps.txt
t=$(ms); node $Q/packages/toolchain/bin/qat.js compress > compress.txt 2>&1; echo "compress exit $? $(( $(ms) - t )) ms" >> steps.txt
sed 's/\x1b\[[0-9;]*m//g' compress.txt | grep -E "qat compress →|QX-COMPRESS|^\[|Error" | head -12 >> steps.txt
cat steps.txt
