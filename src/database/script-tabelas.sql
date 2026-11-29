CREATE DATABASE IF NOT EXISTS monitore;
USE monitore;

-- ============================================================
-- 1. TABELA EMPRESA
-- ============================================================

CREATE TABLE empresa (
    id_empresa INT PRIMARY KEY AUTO_INCREMENT,
    razao_social VARCHAR(200) NOT NULL,
    cnpj CHAR(14) NOT NULL UNIQUE,
    email VARCHAR(150) NOT NULL,
    tipo VARCHAR(45) NOT NULL
);


-- ============================================================
-- 2. TABELA ENDERECO
-- ============================================================

CREATE TABLE endereco (
    id_endereco INT PRIMARY KEY AUTO_INCREMENT,
    cep CHAR(8) NOT NULL,
    logradouro VARCHAR(200) NOT NULL,
    numero VARCHAR(20) NOT NULL,
    complemento VARCHAR(100),
    bairro VARCHAR(100) NOT NULL,
    cidade VARCHAR(100) NOT NULL,
    estado VARCHAR(80) NOT NULL
);


-- ============================================================
-- 3. TABELA TORRE
-- ============================================================

CREATE TABLE torre (
    id_torre INT PRIMARY KEY AUTO_INCREMENT,
    nome VARCHAR(100) NOT NULL,
    codigo VARCHAR(100) NOT NULL,
    monitoramento_ativo TINYINT(1) NOT NULL DEFAULT 1,

    fk_fabricante INT NOT NULL,
    fk_endereco INT NOT NULL,
    fk_mineradora INT NOT NULL,

    CONSTRAINT fk_torre_fabricante
        FOREIGN KEY (fk_fabricante)
        REFERENCES empresa(id_empresa),

    CONSTRAINT fk_torre_endereco
        FOREIGN KEY (fk_endereco)
        REFERENCES endereco(id_endereco),

    CONSTRAINT fk_torre_mineradora
        FOREIGN KEY (fk_mineradora)
        REFERENCES empresa(id_empresa)
);


-- ============================================================
-- 4. TABELA PC INDUSTRIAL
-- ============================================================

CREATE TABLE PC_Industrial (
    id_pc_industrial INT PRIMARY KEY AUTO_INCREMENT,
    nome CHAR(100) NOT NULL,
    hostname VARCHAR(100) NOT NULL UNIQUE,
    status_operacional VARCHAR(20) NOT NULL,
    fk_torre INT NOT NULL UNIQUE,
    uuid VARCHAR(45) NOT NULL UNIQUE,

    CONSTRAINT fk_pc_torre
        FOREIGN KEY (fk_torre)
        REFERENCES torre(id_torre)
);


-- ============================================================
-- 5. TABELA COMPONENTE
-- ============================================================

CREATE TABLE componente (
    id_componente INT PRIMARY KEY AUTO_INCREMENT,
    nome VARCHAR(100) NOT NULL UNIQUE
);


-- ============================================================
-- 6. TABELA LIMITE_ALERTA
-- ============================================================

CREATE TABLE limite_alerta (
    fk_pc_industrial INT NOT NULL,
    fk_componente INT NOT NULL,
    atencao DECIMAL(10,2) NOT NULL,
    critico DECIMAL(10,2) NOT NULL,
    limite_alerta_diario INT UNSIGNED NOT NULL DEFAULT 10,

    PRIMARY KEY (fk_pc_industrial, fk_componente),

    CONSTRAINT fk_limite_pc
        FOREIGN KEY (fk_pc_industrial)
        REFERENCES PC_Industrial(id_pc_industrial),

    CONSTRAINT fk_limite_componente
        FOREIGN KEY (fk_componente)
        REFERENCES componente(id_componente),

    CONSTRAINT chk_limite_alerta_diario
        CHECK (limite_alerta_diario > 0)
);

-- Script para banco novo: a coluna já nasce na CREATE TABLE acima.
-- Não há ALTER TABLE aqui para não quebrar uma instalação limpa no Docker.


-- ============================================================
-- 7. TABELA USUARIO
-- ============================================================

CREATE TABLE usuario (
    id_usuario INT PRIMARY KEY AUTO_INCREMENT,
    nome VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE,
    cpf CHAR(11) NOT NULL UNIQUE,
    senha VARCHAR(100) NOT NULL,
    data_nascimento DATE,
    telefone VARCHAR(20),
    ultimo_acesso DATETIME,

    fk_empresa INT NOT NULL,

    cargo VARCHAR(100) NOT NULL,

    CONSTRAINT fk_usuario_empresa
        FOREIGN KEY (fk_empresa)
        REFERENCES empresa(id_empresa),

    CONSTRAINT chk_cargo
        CHECK (cargo IN ('Administrador', 'Operador', 'Suporte'))
);

-- ============================================================
-- 8. TABELA PERMISSIONAMENTO
-- ============================================================

CREATE TABLE permissionamento (
    usuario_id_usuario INT NOT NULL,
    torre_id_torre INT NOT NULL,

    PRIMARY KEY (usuario_id_usuario, torre_id_torre),

    CONSTRAINT fk_permissionamento_usuario
        FOREIGN KEY (usuario_id_usuario)
        REFERENCES usuario(id_usuario),

    CONSTRAINT fk_permissionamento_torre
        FOREIGN KEY (torre_id_torre)
        REFERENCES torre(id_torre)
);



-- ============================================================
-- INSERINDO EMPRESAS
-- ============================================================

-- ============================================================
-- FABRICANTE (id_empresa = 1)
-- ============================================================

INSERT INTO empresa (
    razao_social,
    cnpj,
    email,
    tipo
)
VALUES (
    'MonitOre Sistemas Industriais Ltda.',
    '00000000000001',
    'contato@monitore.com.br',
    'Fabricante'
);


-- ============================================================
-- 5 MINERADORAS / CLIENTES
-- 4 com torres cadastradas e 1 sem torre (Serra Verde).
-- ============================================================

INSERT INTO empresa (
    razao_social,
    cnpj,
    email,
    tipo
)
VALUES
(
    'Vale S.A.',
    '33592510000154',
    'contato@vale.com',
    'Mineradora'
),

(
    'CSN Mineracao S.A.',
    '08189185000100',
    'contato@csn.com.br',
    'Mineradora'
),

(
    'Anglo American Mineracao Brasil Ltda.',
    '00000000000201',
    'contato@anglo.com.br',
    'Mineradora'
),

(
    'Samarco Mineracao S.A.',
    '00000000000202',
    'contato@samarco.com.br',
    'Mineradora'
),

(
    'Mineralacao Serra Verde S.A.',
    '00000000000203',
    'contato@serra-verde.com.br',
    'Mineradora'
);


-- ============================================================
-- ENDEREÇOS (1 por torre)
-- ============================================================

INSERT INTO endereco (
    cep,
    logradouro,
    numero,
    complemento,
    bairro,
    cidade,
    estado
)
VALUES
(
    '35900000',
    'Avenida das Minas',
    '1000',
    NULL,
    'Centro',
    'Itabira',
    'Minas Gerais'
),

(
    '36415000',
    'Rodovia BR-040',
    '5000',
    'Unidade Industrial',
    'Zona Rural',
    'Congonhas',
    'Minas Gerais'
),

(
    '35420000',
    'Rodovia BR-262',
    '1200',
    'Unidade Operacional',
    'Zona Rural',
    'Mariana',
    'Minas Gerais'
),

(
    '35860000',
    'Avenida das Operacoes',
    '800',
    NULL,
    'Centro',
    'Conceicao do Mato Dentro',
    'Minas Gerais'
),

(
    '36420000',
    'Avenida Industrial',
    '1500',
    'Distrito Industrial',
    'Distrito Industrial',
    'Ouro Branco',
    'Minas Gerais'
),

(
    '35685000',
    'Rodovia BR-381',
    '2200',
    NULL,
    'Zona Industrial',
    'Itatiaiucu',
    'Minas Gerais'
),

(
    '38183000',
    'Avenida Mineral',
    '700',
    NULL,
    'Distrito Industrial',
    'Araxá',
    'Minas Gerais'
),

(
    '38600000',
    'Rodovia MG-010',
    '3500',
    NULL,
    'Zona Rural',
    'Paracatu',
    'Minas Gerais'
),

(
    '68275000',
    'Rodovia PA-254',
    '100',
    NULL,
    'Zona Rural',
    'Porto Trombetas',
    'Pará'
),

(
    '29160000',
    'Avenida Siderurgia',
    '1800',
    NULL,
    'Distrito Industrial',
    'Serra',
    'Espírito Santo'
);


-- ============================================================
-- TORRES
--
-- Fabricante:
-- id_empresa = 1
--
-- Mineradoras:
-- Vale        = 2  -> 3 torres
-- CSN         = 3  -> 3 torres
-- Anglo       = 4  -> 2 torres
-- Samarco     = 5  -> 2 torres
-- Serra Verde = 6  -> 0 torres
--
-- 10 TORRES NO TOTAL
-- ============================================================

INSERT INTO torre (
    nome,
    codigo,
    monitoramento_ativo,
    fk_fabricante,
    fk_endereco,
    fk_mineradora
)
VALUES

-- VALE (3)
(
    'Torre Vale 01',
    'TORRE-VALE-01',
    1,
    1,
    1,
    2
),

(
    'Torre Vale 02',
    'TORRE-VALE-02',
    1,
    1,
    2,
    2
),

(
    'Torre Vale 03',
    'TORRE-VALE-03',
    1,
    1,
    3,
    2
),

-- CSN (3)
(
    'Torre CSN 01',
    'TORRE-CSN-01',
    1,
    1,
    4,
    3
),

(
    'Torre CSN 02',
    'TORRE-CSN-02',
    1,
    1,
    5,
    3
),

(
    'Torre CSN 03',
    'TORRE-CSN-03',
    1,
    1,
    6,
    3
),

-- ANGLO AMERICAN (2)
(
    'Torre Anglo 01',
    'TORRE-ANGLO-01',
    1,
    1,
    7,
    4
),

(
    'Torre Anglo 02',
    'TORRE-ANGLO-02',
    1,
    1,
    8,
    4
),

-- SAMARCO (2)
(
    'Torre Samarco 01',
    'TORRE-SAMARCO-01',
    1,
    1,
    9,
    5
),

(
    'Torre Samarco 02',
    'TORRE-SAMARCO-02',
    1,
    1,
    10,
    5
);

-- SERRA VERDE (id_empresa = 6) fica sem torre de propósito.


-- ============================================================
-- PC INDUSTRIAL
--
-- 1 PC INDUSTRIAL PARA CADA TORRE
-- TOTAL = 10 PCS INDUSTRIAIS
-- ============================================================

INSERT INTO PC_Industrial (
    nome,
    hostname,
    status_operacional,
    fk_torre,
    uuid
)
VALUES

-- VALE
(
    'PC-INDUSTRIAL-000000000000000000000001',
    'PC-VALE-01',
    'Ativo',
    1,
    '550e8400-e29b-41d4-a716-000000000001'
),

(
    'PC-INDUSTRIAL-000000000000000000000002',
    'PC-VALE-02',
    'Ativo',
    2,
    '550e8400-e29b-41d4-a716-000000000002'
),

(
    'PC-INDUSTRIAL-000000000000000000000003',
    'PC-VALE-03',
    'Ativo',
    3,
    '550e8400-e29b-41d4-a716-000000000003'
),

-- CSN
(
    'PC-INDUSTRIAL-000000000000000000000004',
    'PC-CSN-01',
    'Ativo',
    4,
    '550e8400-e29b-41d4-a716-000000000004'
),

(
    'PC-INDUSTRIAL-000000000000000000000005',
    'PC-CSN-02',
    'Ativo',
    5,
    '550e8400-e29b-41d4-a716-000000000005'
),

(
    'PC-INDUSTRIAL-000000000000000000000006',
    'PC-CSN-03',
    'Ativo',
    6,
    '550e8400-e29b-41d4-a716-000000000006'
),

-- ANGLO AMERICAN
(
    'PC-INDUSTRIAL-000000000000000000000007',
    'PC-ANGLO-01',
    'Ativo',
    7,
    '550e8400-e29b-41d4-a716-000000000007'
),

(
    'PC-INDUSTRIAL-000000000000000000000008',
    'PC-ANGLO-02',
    'Ativo',
    8,
    '550e8400-e29b-41d4-a716-000000000008'
),

-- SAMARCO
(
    'PC-INDUSTRIAL-000000000000000000000009',
    'PC-SAMARCO-01',
    'Ativo',
    9,
    '550e8400-e29b-41d4-a716-000000000009'
),

(
    'PC-INDUSTRIAL-000000000000000000000010',
    'PC-SAMARCO-02',
    'Ativo',
    10,
    '550e8400-e29b-41d4-a716-000000000010'
);


-- ============================================================
-- COMPONENTES
-- ============================================================

INSERT INTO componente (
    nome
)
VALUES
    ('CPU'),
    ('RAM'),
    ('DISCO');


-- ============================================================
-- LIMITES DE ALERTA
--
-- 10 PCs x 3 componentes = 30 linhas.
-- limite_alerta_diario = 10 para todos (origem da linha tracejada).
-- ============================================================

INSERT INTO limite_alerta (
    fk_pc_industrial,
    fk_componente,
    atencao,
    critico,
    limite_alerta_diario
)
SELECT
    pc.id_pc_industrial,
    c.id_componente,
    80.00,
    90.00,
    10
FROM PC_Industrial pc
CROSS JOIN componente c;


-- ============================================================
-- USUÁRIOS
--
-- Todos pertencem ao fabricante (id_empresa = 1).
-- O cargo 'Suporte' é aceito pelo CHECK da tabela e existe neste seed
-- (Emerson Leme), mas a tela personalizada dele não existe nesta branch.
-- ============================================================

INSERT INTO usuario (
    nome,
    email,
    cpf,
    senha,
    data_nascimento,
    telefone,
    ultimo_acesso,
    fk_empresa,
    cargo
)
VALUES

-- ============================================================
-- ADMINISTRADOR
-- ============================================================

(
    'Igor Rodrigues',
    'igor.rodrigues@monitore.com.br',
    '00000000001',
    '123456',
    '1990-05-15',
    '(11) 99999-1001',
    '2026-09-26 08:30:00',
    1,
    'Administrador'
),

-- ============================================================
-- OPERADORES
-- ============================================================

(
    'Raian Santos',
    'raian.santos@monitore.com.br',
    '00000000002',
    '123456',
    '1995-03-22',
    '(11) 99999-1002',
    '2026-09-26 08:35:00',
    1,
    'Operador'
),

(
    'Rafael Oliveira Costa',
    'rafael.costa@monitore.com.br',
    '00000000003',
    '123456',
    '1993-07-10',
    '(11) 99999-1003',
    '2026-09-26 08:40:00',
    1,
    'Operador'
),

(
    'Juliana Martins Rocha',
    'juliana.rocha@monitore.com.br',
    '00000000004',
    '123456',
    '1997-11-05',
    '(11) 99999-1004',
    '2026-09-26 08:45:00',
    1,
    'Operador'
),

(
    'Lucas Ferreira Lima',
    'lucas.lima@monitore.com.br',
    '00000000005',
    '123456',
    '1994-01-18',
    '(11) 99999-1005',
    '2026-09-26 08:50:00',
    1,
    'Operador'
),

(
    'Amanda Rodrigues Silva',
    'amanda.silva@monitore.com.br',
    '00000000006',
    '123456',
    '1996-09-27',
    '(11) 99999-1006',
    '2026-09-26 08:55:00',
    1,
    'Operador'
),

(
    'Gabriel Pereira Mendes',
    'gabriel.mendes@monitore.com.br',
    '00000000007',
    '123456',
    '1992-12-03',
    '(11) 99999-1007',
    '2026-09-26 09:00:00',
    1,
    'Operador'
),

-- ============================================================
-- SUPORTE
-- ============================================================



(
    'Emerson Leme',
    'emerson.leme@monitore.com.br',
    '00000000008',
    '123456',
    '1988-06-12',
    '(11) 99999-1008',
    '2026-09-26 09:05:00',
    1,
    'Suporte'
);


-- ============================================================
-- PERMISSIONAMENTO
--
-- Usuários do fabricante enxergam todas as torres cadastradas.
-- 8 usuários x 10 torres = 80 permissões.
-- ============================================================

INSERT INTO permissionamento (
    usuario_id_usuario,
    torre_id_torre
)
SELECT
    u.id_usuario,
    t.id_torre
FROM usuario u
CROSS JOIN torre t
WHERE u.fk_empresa = 1;
