export function getTransferSolInstruction(): never {
  throw new Error(
    '@solana-program/system is not installed. Echo widget does not use Solana wallets.',
  );
}
