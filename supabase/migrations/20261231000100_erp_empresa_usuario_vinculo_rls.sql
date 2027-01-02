-- PR 7: empresa, vinculo de usuario e operador de plataforma com RLS.
-- Base documental: arvore 795615e9 reconstruida, com a migracao do PR 6.
BEGIN;
SET LOCAL ROLE erp_dono;

CREATE TABLE erp.tenant (
    id uuid PRIMARY KEY,
    logo_ref text
);

CREATE TABLE erp_interno.usuario_vinculo (
    usuario_id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES erp.tenant (id),
    perfil text NOT NULL,
    ativo boolean NOT NULL,
    CONSTRAINT usuario_vinculo_perfil_check
        CHECK (perfil IN ('ADMIN', 'GESTOR', 'FINANCEIRO', 'SUPORTE', 'COMERCIAL'))
);

CREATE TABLE erp_interno.operador_plataforma (
    usuario_id uuid PRIMARY KEY,
    ativo boolean NOT NULL
);

ALTER TABLE erp.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp.tenant FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_interno.usuario_vinculo ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_interno.usuario_vinculo FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_interno.operador_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_interno.operador_plataforma FORCE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE
    erp.tenant, erp_interno.usuario_vinculo, erp_interno.operador_plataforma
    FROM PUBLIC, anon, authenticated, erp_funcoes, erp_consulta, erp_operador, erp_suporte;
GRANT SELECT ON TABLE erp_interno.usuario_vinculo, erp_interno.operador_plataforma TO erp_funcoes;

-- O contexto da requisicao deve vir do token verificado no servidor.
CREATE POLICY p_08a ON erp_interno.usuario_vinculo
    AS PERMISSIVE FOR SELECT TO erp_funcoes
    USING (
        usuario_id::text = (NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    );

CREATE POLICY p_08b ON erp_interno.operador_plataforma
    AS PERMISSIVE FOR SELECT TO erp_funcoes
    USING (
        usuario_id::text = (NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    );

RESET ROLE;
COMMIT;
