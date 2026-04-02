import crypto from 'crypto';

export const genertePassword = ()=>{
    return crypto.randomBytes(4).toString('hex');
}