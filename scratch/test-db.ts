
import mariadb from 'mariadb';
import 'dotenv/config';

async function testConnection() {
  const dbUrl = process.env.DATABASE_URL;
  console.log('Testing connection to:', dbUrl);
  
  if (!dbUrl) {
    console.error('DATABASE_URL is not defined');
    return;
  }
  const pool = mariadb.createPool(dbUrl.replace('mysql://', 'mariadb://'));
  
  try {
    const conn = await pool.getConnection();
    console.log('Successfully connected!');
    const rows = await conn.query('SELECT 1 as test');
    console.log('Query result:', rows);
    conn.release();
  } catch (err) {
    console.error('Connection failed:', err);
  } finally {
    await pool.end();
  }
}

testConnection();
