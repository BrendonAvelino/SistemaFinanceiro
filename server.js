'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !m[1].startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
loadEnv();
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Math.max(1, Math.min(65535, Number(process.env.PORT || 3000)));
const PASSWORD = process.env.APP_PASSWORD || '';
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const DATA_DIR = path.resolve(__dirname, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'financas.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS ganhos (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, origem TEXT NOT NULL, valor_centavos INTEGER NOT NULL CHECK(valor_centavos > 0), observacao TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS gastos (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, descricao TEXT NOT NULL, categoria TEXT NOT NULL DEFAULT '', tipo TEXT NOT NULL CHECK(tipo IN ('Fixo','Variável')), pagamento TEXT NOT NULL, valor_centavos INTEGER NOT NULL CHECK(valor_centavos > 0), criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS configuracoes (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);`);
const DEFAULTS = {
  categorias: [
    { nome:'Moradia', limite:0 }, { nome:'Contas (luz/água/internet)', limite:0 }, { nome:'Alimentação', limite:0 },
    { nome:'Transporte', limite:0 }, { nome:'Saúde', limite:0 }, { nome:'Lazer', limite:0 }, { nome:'Educação', limite:0 },
    { nome:'Dívidas e parcelas', limite:0 }, { nome:'Assinaturas', limite:0 }, { nome:'Compras pessoais', limite:0 },
    { nome:'Imprevistos', limite:0 }, { nome:'Outros', limite:0 }
  ], origens: ['Trabalho','Extra/freela','Reembolso','Presente','Outros'],
  pagamentos: ['Pix','Débito','Crédito','Dinheiro','Boleto'], metaPercentual:20, metaReserva:300000, reservaGuardada:0
};
const stmt = (sql) => db.prepare(sql);
function getConfig() {
  const row = stmt("SELECT valor FROM configuracoes WHERE chave='app'").get();
  if (!row) { saveConfig(DEFAULTS); return structuredClone(DEFAULTS); }
  try { return { ...structuredClone(DEFAULTS), ...JSON.parse(row.valor) }; } catch { return structuredClone(DEFAULTS); }
}
function saveConfig(value) { stmt("INSERT INTO configuracoes(chave,valor) VALUES('app',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor").run(JSON.stringify(value)); }
getConfig();
const sessions = new Map();
let failedLogins = 0, lockedUntil = 0;
const SAFE_METHODS = new Set(['GET','HEAD','OPTIONS']);
function send(res, status, body, headers={}) { const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)); res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Content-Length': payload.length, 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY', 'Referrer-Policy':'same-origin', 'Cache-Control':'no-store', ...headers }); res.end(payload); }
function json(res, status, data, headers={}) { send(res,status,data,headers); }
function cookies(req) { return Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),decodeURIComponent(x.slice(i+1))]})); }
function validDate(s) { if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d=new Date(`${s}T12:00:00Z`); return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s; }
function text(v, name, max, required=true) { if(typeof v!=='string') throw new Error(`${name}: texto inválido.`); const s=v.trim(); if(required&&!s) throw new Error(`${name}: campo obrigatório.`); if(s.length>max) throw new Error(`${name}: máximo de ${max} caracteres.`); return s; }
function configText(v, name) { if(typeof v!=='string') throw new Error(`${name}: texto inválido.`); const s=v.trim(); if(!s) throw new Error(`${name}: campo obrigatório.`); return s; }
function cents(v) { if(!Number.isSafeInteger(v)||v<=0) throw new Error('O valor deve ser maior que zero e informado em centavos inteiros.'); return v; }
function body(req) { return new Promise((resolve,reject)=>{let size=0, chunks=[];req.on('data',c=>{size+=c.length;if(size>1024*1024){reject(Object.assign(new Error('Corpo da requisição muito grande.'),{status:413}));req.destroy();}else chunks.push(c)});req.on('end',()=>{try{resolve(chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{});}catch{reject(Object.assign(new Error('JSON inválido.'),{status:400}));}});req.on('error',reject);}); }
function maybeBackup(force=false) { const today=new Date().toISOString().slice(0,10); const marker=path.join(BACKUP_DIR,`.backup-${today}`); if(!force&&fs.existsSync(marker))return; try { db.exec('PRAGMA wal_checkpoint(FULL)'); const dest=path.join(BACKUP_DIR,`financas-${today}-${Date.now()}.db`); fs.copyFileSync(path.join(DATA_DIR,'financas.db'),dest); fs.writeFileSync(marker,'ok'); const files=fs.readdirSync(BACKUP_DIR).filter(f=>/^financas-.*\.db$/.test(f)).map(f=>({f,t:fs.statSync(path.join(BACKUP_DIR,f)).mtimeMs})).sort((a,b)=>b.t-a.t); for(const x of files.slice(14))fs.unlinkSync(path.join(BACKUP_DIR,x.f)); } catch(e) { console.error('Falha no backup:',e.message); } }
function rows(table) { return stmt(`SELECT * FROM ${table} ORDER BY data DESC, id DESC`).all(); }
function publicData() { return { ganhos: rows('ganhos').map(r=>({id:r.id,data:r.data,origem:r.origem,valorCentavos:r.valor_centavos,observacao:r.observacao})), gastos: rows('gastos').map(r=>({id:r.id,data:r.data,descricao:r.descricao,categoria:r.categoria,tipo:r.tipo,pagamento:r.pagamento,valorCentavos:r.valor_centavos})), config:getConfig() }; }
function validateEntry(kind, b) {
  if(!validDate(b.data)) throw new Error('Informe uma data real no formato AAAA-MM-DD.');
  const valorCentavos=cents(b.valorCentavos);
  if(kind==='ganhos') return {data:b.data,origem:text(b.origem,'Origem',80),valor_centavos:valorCentavos,observacao:text(b.observacao??'','Observação',500,false)};
  const tipo=text(b.tipo,'Tipo',20); if(!['Fixo','Variável'].includes(tipo))throw new Error('Tipo deve ser Fixo ou Variável.');
  return {data:b.data,descricao:text(b.descricao,'Descrição',160),categoria:text(b.categoria??'','Categoria',80,false),tipo,pagamento:text(b.pagamento,'Pagamento',60),valor_centavos:valorCentavos};
}
function insertEntry(kind, v) { const keys=Object.keys(v), cols=keys.join(','), marks=keys.map(()=>'?').join(','); return stmt(`INSERT INTO ${kind} (${cols}) VALUES (${marks})`).run(...keys.map(k=>v[k])).lastInsertRowid; }
function updateEntry(kind,id,v) { const keys=Object.keys(v);stmt(`UPDATE ${kind} SET ${keys.map(k=>`${k}=?`).join(',')}, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`).run(...keys.map(k=>v[k]),id); }
function safeStatic(req,res,url) { let pathname; try { pathname=decodeURIComponent(url.pathname); } catch { return send(res,400,'Caminho inválido'); } if(pathname==='/')pathname='/index.html'; const file=path.resolve(PUBLIC_DIR,'.'+pathname); if(!file.startsWith(PUBLIC_DIR+path.sep)&&file!==PUBLIC_DIR)return send(res,403,'Proibido'); let st;try{st=fs.statSync(file)}catch{return send(res,404,'Não encontrado')}if(!st.isFile())return send(res,404,'Não encontrado');const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'});fs.createReadStream(file).pipe(res); }
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(!SAFE_METHODS.has(req.method)) { const origin=req.headers.origin; if(origin) { const host=req.headers.host; let o;try{o=new URL(origin)}catch{} if(!o||o.host!==host)return json(res,403,{error:'Origem não permitida.'}); } }
  if(url.pathname.startsWith('/api/')) {
    if(PASSWORD) {
      if(url.pathname==='/api/login'&&req.method==='POST') { if(Date.now()<lockedUntil)return json(res,429,{error:'Muitas tentativas. Aguarde 10 minutos.'});try{const b=await body(req);if(typeof b.password!=='string'||!crypto.timingSafeEqual(Buffer.from(crypto.createHash('sha256').update(b.password).digest()),Buffer.from(crypto.createHash('sha256').update(PASSWORD).digest()))) {failedLogins++;if(failedLogins>=5){lockedUntil=Date.now()+600000;failedLogins=0;}return json(res,401,{error:'Senha incorreta.'});}failedLogins=0;const token=crypto.randomBytes(32).toString('hex');sessions.set(token,Date.now()+90*86400000);return json(res,200,{ok:true},{'Set-Cookie':`finance_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000`});}catch(e){return json(res,e.status||400,{error:e.message});} }
      if(url.pathname==='/api/logout'&&req.method==='POST'){sessions.delete(cookies(req).finance_session);return json(res,200,{ok:true},{'Set-Cookie':'finance_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});}
      const token=cookies(req).finance_session, expiry=sessions.get(token);if(!expiry||expiry<Date.now()){sessions.delete(token);return json(res,401,{error:'É necessário entrar com a senha.',loginRequired:true});}
    }
    try {
      if(url.pathname==='/api/login-status'&&req.method==='GET')return json(res,200,{required:!!PASSWORD});
      if(url.pathname==='/api/data'&&req.method==='GET')return json(res,200,publicData());
      if(url.pathname==='/api/config'&&req.method==='PUT'){const b=await body(req);const config=validateConfig(b);const old=getConfig();db.exec('BEGIN IMMEDIATE');try{for(const prev of old.categorias){const next=config.categorias.find(c=>c.nome.toLocaleLowerCase('pt-BR')===prev.nome.toLocaleLowerCase('pt-BR'));if(next&&next.nome!==prev.nome)stmt('UPDATE gastos SET categoria=? WHERE categoria=?').run(next.nome,prev.nome);else if(!next)stmt('UPDATE gastos SET categoria=? WHERE categoria=?').run('Sem categoria',prev.nome);}saveConfig(config);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return json(res,200,{config});}
      const match=url.pathname.match(/^\/api\/(ganhos|gastos)(?:\/(\d+))?$/);
      if(match){const kind=match[1],id=match[2]?Number(match[2]):null;if(req.method==='POST'&&!id){const b=await body(req),v=validateEntry(kind,b),newId=insertEntry(kind,v);return json(res,201,{id:newId,...v,valorCentavos:v.valor_centavos});}if(req.method==='PUT'&&id){const b=await body(req),v=validateEntry(kind,b);const result=stmt(`UPDATE ${kind} SET ${Object.keys(v).map(k=>`${k}=?`).join(',')}, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`).run(...Object.values(v),id);if(!result.changes)return json(res,404,{error:'Lançamento não encontrado.'});return json(res,200,{id,...v,valorCentavos:v.valor_centavos});}if(req.method==='DELETE'&&id){const result=stmt(`DELETE FROM ${kind} WHERE id=?`).run(id);return result.changes?json(res,200,{ok:true}):json(res,404,{error:'Lançamento não encontrado.'});}}
      if(url.pathname==='/api/backup'&&req.method==='GET')return json(res,200,{version:1,exportadoEm:new Date().toISOString(),...publicData()});
      if(url.pathname==='/api/backup'&&req.method==='POST'){const b=await body(req);const parsed=validateBackup(b);db.exec('BEGIN IMMEDIATE');try{db.exec('DELETE FROM ganhos; DELETE FROM gastos;');for(const x of parsed.ganhos)insertEntry('ganhos',validateEntry('ganhos',x));for(const x of parsed.gastos)insertEntry('gastos',validateEntry('gastos',x));saveConfig(validateConfig(parsed.config));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return json(res,200,{ok:true});}
      if(url.pathname==='/api/reset'&&req.method==='POST'){maybeBackup(true);db.exec('BEGIN IMMEDIATE');try{db.exec('DELETE FROM ganhos; DELETE FROM gastos;');saveConfig(DEFAULTS);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return json(res,200,{ok:true});}
      return json(res,404,{error:'Rota não encontrada.'});
    } catch(e) { console.error(e);return json(res,e.status||400,{error:e.message||'Erro interno.'}); }
  }
  if(req.method==='GET'||req.method==='HEAD')return safeStatic(req,res,url);
  return send(res,405,'Método não permitido');
});
function validateConfig(b) {
  if(!b||typeof b!=='object')throw new Error('Configuração inválida.');
  const list=(v,label)=>{if(!Array.isArray(v))throw new Error(`${label} inválido.`);return v.map(x=>configText(x,label));};
  if(!Array.isArray(b.categorias))throw new Error('Categorias inválidas.');
  const seen=new Set();const categorias=b.categorias.map(c=>{const nome=configText(c.nome,'Categoria');const key=nome.toLocaleLowerCase('pt-BR');if(seen.has(key))throw new Error('Não pode haver categorias repetidas.');seen.add(key);if(!Number.isSafeInteger(c.limite)||c.limite<0)throw new Error('Limite deve ser um valor inteiro em centavos.');return {nome,limite:c.limite};});
  if(!Number.isFinite(b.metaPercentual)||b.metaPercentual<0)throw new Error('A meta percentual precisa ser um número válido igual ou maior que zero.');
  for(const k of ['metaReserva','reservaGuardada'])if(!Number.isSafeInteger(b[k])||b[k]<0)throw new Error('Valores da reserva inválidos.');
  return {categorias,origens:list(b.origens,'Origem'),pagamentos:list(b.pagamentos,'Pagamento'),metaPercentual:b.metaPercentual,metaReserva:b.metaReserva,reservaGuardada:b.reservaGuardada};
}
function validateBackup(b){if(!b||!Array.isArray(b.ganhos)||!Array.isArray(b.gastos)||!b.config)throw new Error('Arquivo de backup inválido.');if(b.ganhos.length>100000||b.gastos.length>100000)throw new Error('Backup muito grande.');return b;}
server.listen(PORT,HOST,()=>{console.log(`Meu Controle Financeiro disponível em http://${HOST==='0.0.0.0'?'SEU-IP-LOCAL':HOST}:${PORT}`);if(!PASSWORD&&HOST!=='127.0.0.1'&&HOST!=='localhost')console.warn('AVISO: servidor exposto na rede sem senha. Configure APP_PASSWORD no .env.');maybeBackup();});
process.on('SIGINT',()=>{try{db.close()}finally{server.close(()=>process.exit(0));}});
