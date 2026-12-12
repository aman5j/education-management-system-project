let authSessionEpoch = 0;

export const getAuthSessionEpoch = () => authSessionEpoch;

export const bumpAuthSessionEpoch = () => {
  authSessionEpoch += 1;
  return authSessionEpoch;
};
