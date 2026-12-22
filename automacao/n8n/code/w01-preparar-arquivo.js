// base64 da Evolution → binário, com caminho seguro para o Storage.
const m = $input.first().json;
const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[(m.mime ?? '').split(';')[0]] ?? 'bin';
const nome = m.arquivo ?? `imagem.${ext}`;
const seguro = nome.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-80);
const mime = (m.mime ?? 'application/octet-stream').split(';')[0];
return [{
  json: { nome, mime, caminho: `${m.lead.id}/${m.message_id.replace(/[^\w-]/g, '')}-${seguro}` },
  binary: { data: { data: m.base64, mimeType: mime, fileName: seguro } },
}];
