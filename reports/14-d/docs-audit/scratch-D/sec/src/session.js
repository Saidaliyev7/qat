import { secret } from 'qat/secret'
export const token = secret(sessionStorage.getItem('session') ?? 'guest')
