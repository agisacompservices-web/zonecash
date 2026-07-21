async function test() {
  try {
    const res = await fetch('http://localhost:3000/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dolphfi@gmail.com', // wait I don't know the exact email
        password: 'Password123!',
        deviceInfo: { deviceId: 'test-device-id', deviceName: 'Test Device' }
      })
    });
    const data = await res.json();
    console.log('Status:', res.status);
    console.log('Data:', data);
  } catch (err) {
    console.error('Error:', err.message);
  }
}
test();
