-- Usuarios del administrador (personas que gestionan el catálogo).
-- La contraseña se guarda solo como hash scrypt con sal (nunca en texto plano).
-- Tras 5 intentos fallidos la cuenta se bloquea 15 minutos (bloqueado_hasta).
-- Rol administrador: todo, incluida la gestión de usuarios. Rol editor: gestiona contenido.

CREATE TABLE usuario (
  id_usuario INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  email VARCHAR(254) COLLATE utf8mb4_unicode_ci NOT NULL,
  password_hash VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  rol ENUM('administrador', 'editor') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'editor',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  intentos_fallidos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  bloqueado_hasta DATETIME NULL DEFAULT NULL,
  ultimo_acceso DATETIME NULL DEFAULT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario),
  UNIQUE KEY uq_usuario_email (email),
  CONSTRAINT ck_usuario_email CHECK (email = LOWER(TRIM(email)) AND email LIKE '%_@_%'),
  CONSTRAINT ck_usuario_nombre CHECK (CHAR_LENGTH(TRIM(nombre)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Auditoría en log_cambios, igual que el resto del modelo. El hash de la contraseña
-- nunca se registra: solo queda constancia de que cambió.
DELIMITER $$

CREATE TRIGGER trg_usuario_ai AFTER INSERT ON usuario FOR EACH ROW
BEGIN
  DECLARE v_id VARCHAR(60) DEFAULT NEW.id_usuario;
  DECLARE v_resp VARCHAR(100) DEFAULT COALESCE(@log_responsable, SUBSTRING_INDEX(USER(), '@', 1));
  INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo,
                           descripcion_cambio, responsable, usuario_bd)
  SELECT 'usuario', v_id, 'INSERT', d.campo, d.valor_anterior, d.valor_nuevo, @log_motivo, v_resp, USER()
  FROM (
    SELECT 'id_usuario' AS campo, CAST(NULL AS CHAR) AS valor_anterior, CAST(NEW.id_usuario AS CHAR) AS valor_nuevo
    UNION ALL SELECT 'nombre', CAST(NULL AS CHAR), CAST(NEW.nombre AS CHAR)
    UNION ALL SELECT 'email', CAST(NULL AS CHAR), CAST(NEW.email AS CHAR)
    UNION ALL SELECT 'rol', CAST(NULL AS CHAR), CAST(NEW.rol AS CHAR)
    UNION ALL SELECT 'activo', CAST(NULL AS CHAR), CAST(NEW.activo AS CHAR)
  ) d;
END$$

CREATE TRIGGER trg_usuario_au AFTER UPDATE ON usuario FOR EACH ROW
BEGIN
  DECLARE v_id VARCHAR(60) DEFAULT NEW.id_usuario;
  DECLARE v_resp VARCHAR(100) DEFAULT COALESCE(@log_responsable, SUBSTRING_INDEX(USER(), '@', 1));
  IF NOT (OLD.nombre <=> NEW.nombre) THEN
    INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo, descripcion_cambio, responsable, usuario_bd)
    VALUES ('usuario', v_id, 'UPDATE', 'nombre', OLD.nombre, NEW.nombre, @log_motivo, v_resp, USER());
  END IF;
  IF NOT (OLD.email <=> NEW.email) THEN
    INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo, descripcion_cambio, responsable, usuario_bd)
    VALUES ('usuario', v_id, 'UPDATE', 'email', OLD.email, NEW.email, @log_motivo, v_resp, USER());
  END IF;
  IF NOT (OLD.rol <=> NEW.rol) THEN
    INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo, descripcion_cambio, responsable, usuario_bd)
    VALUES ('usuario', v_id, 'UPDATE', 'rol', OLD.rol, NEW.rol, @log_motivo, v_resp, USER());
  END IF;
  IF NOT (OLD.activo <=> NEW.activo) THEN
    INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo, descripcion_cambio, responsable, usuario_bd)
    VALUES ('usuario', v_id, 'UPDATE', 'activo', OLD.activo, NEW.activo, @log_motivo, v_resp, USER());
  END IF;
  IF NOT (OLD.password_hash <=> NEW.password_hash) THEN
    INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo, descripcion_cambio, responsable, usuario_bd)
    VALUES ('usuario', v_id, 'UPDATE', 'password_hash', NULL, NULL, COALESCE(@log_motivo, 'Cambio de contraseña'), v_resp, USER());
  END IF;
END$$

CREATE TRIGGER trg_usuario_ad AFTER DELETE ON usuario FOR EACH ROW
BEGIN
  DECLARE v_id VARCHAR(60) DEFAULT OLD.id_usuario;
  DECLARE v_resp VARCHAR(100) DEFAULT COALESCE(@log_responsable, SUBSTRING_INDEX(USER(), '@', 1));
  INSERT INTO log_cambios (tabla_afectada, id_registro, accion, campo, valor_anterior, valor_nuevo,
                           descripcion_cambio, responsable, usuario_bd)
  SELECT 'usuario', v_id, 'DELETE', d.campo, d.valor_anterior, d.valor_nuevo, @log_motivo, v_resp, USER()
  FROM (
    SELECT 'id_usuario' AS campo, CAST(OLD.id_usuario AS CHAR) AS valor_anterior, CAST(NULL AS CHAR) AS valor_nuevo
    UNION ALL SELECT 'nombre', CAST(OLD.nombre AS CHAR), CAST(NULL AS CHAR)
    UNION ALL SELECT 'email', CAST(OLD.email AS CHAR), CAST(NULL AS CHAR)
    UNION ALL SELECT 'rol', CAST(OLD.rol AS CHAR), CAST(NULL AS CHAR)
    UNION ALL SELECT 'activo', CAST(OLD.activo AS CHAR), CAST(NULL AS CHAR)
  ) d;
END$$

DELIMITER ;
