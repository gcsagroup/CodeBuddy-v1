import { createHash } from 'node:crypto';

// Administrator-based default DACLs lose their effective user grant when the
// native runner disables Administrators. Keep the capability access check and
// add TokenUser only to objects created by this restricted token.
export function patchWindowsTokenDefaultDacl(source) {
  if (createHash('sha256').update(source).digest('hex') !==
      '0bb3a34508785bdc34626542f9358d398fd9f60fdaf4b48201dfdff2122f25fc')
    throw new Error('Review the pinned Windows token default-DACL contract.');
  const definition = 'function setTokenDefaultDaclGrant(api, token, sidPtr) {';
  const call = 'setTokenDefaultDaclGrant(api, restrictedToken, this.tempWriteSidPtr ?? this.writeSidPtr ?? worldSid);';
  if (source.split(definition).length !== 2 || source.split(call).length !== 2)
    throw new Error('Native token default-DACL seam changed.');
  return source.replace(definition, `function grantTokenUserDefaultDacl(api, token) {
	const neededSlot = allocUint32();
	api.getTokenInformation(token, 1, null, 0, neededSlot);
	const needed = decodeUint32(neededSlot);
	if (needed < 16) throwLastError$1(api, "GetTokenInformation", "TokenUser size query");
	const user = Buffer.alloc(needed);
	if (api.getTokenInformation(token, 1, user, user.length, neededSlot) === 0)
		throwLastError$1(api, "GetTokenInformation", "TokenUser");
	const sid = decodePtrAt(user, 0);
	if (sid === null || api.isValidSid(sid) === 0)
		throw new Error("TokenUser carries no valid SID; refusing restricted process startup");
	setTokenDefaultDaclGrant(api, token, sid);
}
${definition}`).replace(call, `${call}
			grantTokenUserDefaultDacl(api, restrictedToken);`);
}
