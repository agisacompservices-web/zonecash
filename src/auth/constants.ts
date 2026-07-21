export const jwtConstants = {
  secret: process.env.JWT_SECRET || 'DO_NOT_USE_THIS_IN_PRODUCTION_SET_A_SECRET_IN_ENV',
  expiresIn: '1h',
  refreshExpiresIn: '7d',
};
