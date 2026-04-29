import dotenv from 'dotenv';

dotenv.config();

export const flutterwaveConfig = {
  publicKey: process.env.FLUTTERWAVE_PUBLIC_KEY || '',
  secretKey: process.env.FLUTTERWAVE_SECRET_KEY || '',
  baseUrl: 'https://api.flutterwave.com/v3',
  
  encryptionKey: process.env.FLUTTERWAVE_ENCRYPTION_KEY || '',
};
export const getFlutterwaveAuth = () => {
  return {
    Authorization: `Bearer ${flutterwaveConfig.secretKey}`,
  };
};