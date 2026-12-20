import qrcode from 'qrcode-generator'

export function invitationQR({id,code}) {
  const qr = qrcode(0,'M')
  qr.addData('shares:v1:'+id+':'+code)
  qr.make()
  return qr
}
