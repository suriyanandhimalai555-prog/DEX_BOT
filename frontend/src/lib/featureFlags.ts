/**
 * The connected browser wallet (MetaMask/WalletConnect) is display-only — it never signs bot trades.
 * Its UI is hidden unless VITE_BROWSER_WALLET_ENABLED=true. All wallet code stays in place.
 */
export const BROWSER_WALLET_ENABLED = import.meta.env.VITE_BROWSER_WALLET_ENABLED === 'true';
