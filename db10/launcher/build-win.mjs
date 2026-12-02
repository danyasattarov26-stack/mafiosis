// Builds the Windows installer on any OS, no Wine: package with electron-builder → stamp the icon and version
// into the .exe with resedit → compile installer.nsi with makensis → write latest.yml for self-updates.
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as ResEdit from 'resedit';
import * as PELibrary from 'pe-library';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')), V = pkg.version, NAME = pkg.build.productName;
const run = c => execSync(c, { stdio: 'inherit' });
fs.rmSync('dist', { recursive: true, force: true });
run('npx electron-builder --win dir --x64 --publish never');

const exePath = `dist/win-unpacked/${NAME}.exe`;
const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exe);
const icon = ResEdit.Data.IconFile.from(fs.readFileSync('build/icon.ico'));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groups[0].id, groups[0].lang, icon.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [a, b, c] = V.split('.').map(Number);
vi.setFileVersion(a, b, c, 0); vi.setProductVersion(a, b, c, 0);
vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: NAME, FileDescription: NAME, CompanyName: 'DB10', LegalCopyright: 'DB10', OriginalFilename: `${NAME}.exe`, InternalName: 'db10-launcher' });
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('stamped icon and version into', exePath);

fs.writeFileSync('dist/win-unpacked/resources/app-update.yml', 'provider: generic\nurl: https://db10.vercel.app/launcher/\nupdaterCacheDirName: db10-launcher-updater\n');
const nsis = path.join(os.homedir(), '.cache/electron-builder/nsis/nsis-3.0.4.1');
execSync(`"${nsis}/linux/makensis" -V2 -DVERSION=${V} installer.nsi`, { stdio: 'inherit', env: { ...process.env, NSISDIR: nsis } });
const setup = `DB10-Launcher-Setup-${V}.exe`, buf = fs.readFileSync(`dist/${setup}`);
const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
const url = `https://github.com/danyasattarov26-stack/mafiosis/releases/download/db10-v${V}/${setup}`;
fs.writeFileSync('dist/latest.yml', `version: ${V}\nfiles:\n  - url: ${url}\n    sha512: ${sha512}\n    size: ${buf.length}\npath: ${url}\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\n`);
console.log(`built dist/${setup} (${(buf.length / 1048576).toFixed(1)} MB) and dist/latest.yml`);
