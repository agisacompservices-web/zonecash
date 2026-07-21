export interface ActivityLog {
  action: string;
  timestamp: Date;
  ip?: string;
  userAgent?: string;
  details?: any;
}
