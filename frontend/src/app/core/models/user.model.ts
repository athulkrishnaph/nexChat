export type UserStatus = 'online' | 'offline' | 'away';

export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  bio?: string;
  status: UserStatus;
  showActivityStatus?: boolean;
  lastSeen?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateProfilePayload {
  name: string;
  bio?: string;
  avatar?: string;
  showActivityStatus?: boolean;
}
