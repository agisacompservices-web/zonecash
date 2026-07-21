const req = {
  headers: {},
  connection: { remoteAddress: undefined },
  ip: undefined
};
const clientIp = req.headers['x-forwarded-for'] || req.connection?.remoteAddress || req.ip || 'Unknown IP';
console.log(clientIp);
