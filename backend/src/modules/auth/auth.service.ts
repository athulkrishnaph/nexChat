import { UserModel } from '../../models/user.model';
import { ApiError } from '../../utils/api-error';
import { signAuthToken } from '../../utils/jwt';
import { LoginInput, RegisterInput } from './auth.validation';

export const registerUser = async (input: RegisterInput) => {
  const existing = await UserModel.findOne({ email: input.email });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists.');
  }

  const user = await UserModel.create({
    name: input.name,
    email: input.email,
    password: input.password,
    status: 'online',
    lastSeen: new Date()
  });

  const token = signAuthToken(user.id);
  return { user: user.toJSON(), token };
};

export const loginUser = async (input: LoginInput) => {
  const user = await UserModel.findOne({ email: input.email }).select('+password');
  if (!user) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  const isMatch = await user.comparePassword(input.password);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  user.status = 'online';
  user.lastSeen = new Date();
  await user.save();

  const token = signAuthToken(user.id);
  return { user: user.toJSON(), token };
};

export const getCurrentUser = async (userId: string) => {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }
  return user.toJSON();
};

export const logoutUser = async (userId: string): Promise<void> => {
  await UserModel.findByIdAndUpdate(userId, {
    status: 'offline',
    lastSeen: new Date()
  });
};
