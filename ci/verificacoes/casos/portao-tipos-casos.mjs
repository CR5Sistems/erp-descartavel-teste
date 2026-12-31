import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verificarTipos } from '../portao-tipos.mjs';

const ref = readFileSync(new URL('../../referencias/retrato-tipos-erp-v1.txt', import.meta.url), 'utf8');
const hex = (s) => Buffer.from(s, 'utf8').toString('hex');
const tipo = (esq, nome, { classe = 'e', definido = 'true', dono = 'postgres', acl = null } = {}) =>
  `tipo|${hex(esq)}|${hex(nome)}|classe=${classe}|definido=${definido}|dono=${hex(dono)}|acl=${acl === null ? '-' : hex(acl)}`;
const retrato = (...l) => [...l, `tipos|v1|${l.length}`].sort().join('\n') + '\n';
const plataforma = tipo('auth', 'fator_sintetico');
const base = retrato(plataforma);
const ver = (a, d, r = ref) => verificarTipos(a, d, r).erros;
const erros = (a, d, ...e) => assert.deepEqual(ver(a, d), e);
let ok = 0;
function caso(nome, f) {
  f();
  ok += 1;
  console.log(`ok tipos: ${nome}`);
}
caso('zero tipos no ERP', () => erros(retrato(), retrato()));
caso('plataforma inalterada', () => erros(base, base));
caso('enum inesperado em erp', () => erros(base, retrato(plataforma, tipo('erp','estado')), 'tipo inesperado depois: erp.estado'));
caso('dominio inesperado em erp_interno', () => erros(base, retrato(plataforma, tipo('erp_interno','dominio',{ classe: 'd' })), 'tipo inesperado depois: erp_interno.dominio'));
caso('tipo inesperado em public', () => erros(base, retrato(plataforma, tipo('public','estado')), 'tipo inesperado depois: public.estado'));
caso('tipo ERP ja existente nao passa', () => {
  const r = retrato(tipo('erp','estado'));
  erros(r, r, 'tipo inesperado antes: erp.estado', 'tipo inesperado depois: erp.estado');
});
caso('tipo removido', () => erros(base, retrato(), 'tipo removido: auth.fator_sintetico'));
caso('dono divergente', () => erros(base, retrato(tipo('auth','fator_sintetico',{ dono: 'erp_dono' })), 'dono de tipo divergente: auth.fator_sintetico'));
caso('ACL NULL nao equivale a ACL vazia', () => erros(base, retrato(tipo('auth','fator_sintetico',{ acl: '{}' })), 'ACL de tipo divergente: auth.fator_sintetico'));
caso('ACL com direito de conceder divergente', () => {
  const r = (acl) => retrato(tipo('auth','fator_sintetico',{acl}));
  erros(r('{editor=U/postgres}'), r('{editor=U*/postgres}'), 'ACL de tipo divergente: auth.fator_sintetico');
});
caso('classe divergente', () => erros(base, retrato(tipo('auth','fator_sintetico',{ classe: 'd' })), 'classe/definicao de tipo divergente: auth.fator_sintetico'));
caso('shell inesperado', () => erros(base, retrato(plataforma, tipo('public','rascunho',{ classe: 'p', definido: 'false' })), 'tipo inesperado depois: public.rascunho'));
caso('identificador citado e UTF-8', () => {
  const t = tipo('erp','Fase | revisão');
  erros(retrato(), retrato(t), 'tipo inesperado depois: erp.<identificador citado>');
});
caso('faltou arquivo/cabecalho', () => assert.throws(() => ver('', base), /ausente/));
caso('faltou linha', () => assert.throws(() => ver('tipos|v1|1\n', base), /contagem/));
caso('cabecalho repetido', () => assert.throws(() => ver(base, base + 'tipos|v1|1\n'), /repetido/));
caso('identidade duplicada com outro dono', () => assert.throws(() => ver(base, retrato(plataforma, tipo('auth','fator_sintetico',{dono:'editor'}))), /repetida/));
caso('ACL invalida', () => assert.throws(() => ver(base, retrato(tipo('auth','fator_sintetico',{acl:'nao_array'}))), /ACL/));
caso('hex invalido e byte NUL', () => {
  assert.throws(() => ver(base, base.replace('61757468','ff')), /campo de tipo/);
  assert.throws(() => ver(base, base.replace('61757468','00')), /campo de tipo/);
});
caso('sem quebra de linha final', () => assert.throws(() => ver(base, base.slice(0,-1)), /formato/));
caso('referencia nao adota observado', () => assert.throws(() => ver(base, base, base), /nao admite/));
console.log(`Casos D2.3: ${ok} conferem`);
