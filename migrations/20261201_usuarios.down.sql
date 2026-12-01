-- Revierte 20261201_usuarios.up.sql. Borra los usuarios del administrador.
DROP TRIGGER IF EXISTS trg_usuario_ai;
DROP TRIGGER IF EXISTS trg_usuario_au;
DROP TRIGGER IF EXISTS trg_usuario_ad;
DROP TABLE IF EXISTS usuario;
