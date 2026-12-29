import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export function verificationPage(dir, app, key) {
  if (!/^[a-zA-Z0-9_-]+$/.test(key) || !/^https:\/\/[a-z0-9.-]+$/.test(app))
    throw Error("Invalid Turnstile configuration");
  const script = `const action=location.hash==="#login"?"login":"api";
function send(token,code){parent.postMessage({action,token,code},"${app}")}
let retried=false;
function failed(code){
  if(!retried && /^(300|600)/.test(code)){retried=true;return}
  send(null,code)
}
function ready(){turnstile.render("#check",{sitekey:"${key}",action,callback:send,retry:"auto","error-callback":failed,"expired-callback":()=>send(null),"timeout-callback":()=>send(null)})}`;
  const hash = createHash("sha256").update(script).digest("base64");
  writeFileSync(
    join(dir, "verify.html"),
    `<!doctype html><html><head><meta charset="utf-8"><title>Hourzo · Cloudflare</title></head>
<body style="margin:0"><div id="check"></div><script>${script}</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ready&amp;render=explicit" async defer></script></body></html>`,
  );
  return `/verify.html
  ! Content-Security-Policy
  Content-Security-Policy: default-src 'none'; script-src 'sha256-${hash}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; connect-src 'self' https://challenges.cloudflare.com; frame-ancestors ${app}; base-uri 'none'; form-action 'none'
`;
}
