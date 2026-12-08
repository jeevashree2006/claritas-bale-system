-- =====================================================================
-- One-time setup on the machine that HOSTS the shared MySQL server.
-- Run as root:   mysql -u root -p < server/database/create-db-user.sql
--
-- Creates the shared application user that BOTH developers put in server/.env.
-- Change the password below before running, and share it privately (never commit it).
-- =====================================================================

CREATE DATABASE IF NOT EXISTS claritas_bale CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- '%' allows connections from the other developer's machine on the LAN / VPN.
CREATE USER IF NOT EXISTS 'claritas_app'@'%' IDENTIFIED BY 'change_me';
CREATE USER IF NOT EXISTS 'claritas_app'@'localhost' IDENTIFIED BY 'change_me';

GRANT ALL PRIVILEGES ON claritas_bale.* TO 'claritas_app'@'%';
GRANT ALL PRIVILEGES ON claritas_bale.* TO 'claritas_app'@'localhost';
FLUSH PRIVILEGES;

-- For remote access also set  bind-address = 0.0.0.0  in my.ini / my.cnf
-- and allow TCP 3306 through the host firewall.
