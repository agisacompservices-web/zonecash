"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mariadb_1 = __importDefault(require("mariadb"));
require("dotenv/config");
async function testConnection() {
    const dbUrl = process.env.DATABASE_URL;
    console.log('Testing connection to:', dbUrl);
    if (!dbUrl) {
        console.error('DATABASE_URL is not defined');
        return;
    }
    const pool = mariadb_1.default.createPool(dbUrl.replace('mysql://', 'mariadb://'));
    try {
        const conn = await pool.getConnection();
        console.log('Successfully connected!');
        const rows = await conn.query('SELECT 1 as test');
        console.log('Query result:', rows);
        conn.release();
    }
    catch (err) {
        console.error('Connection failed:', err);
    }
    finally {
        await pool.end();
    }
}
testConnection();
//# sourceMappingURL=test-db.js.map