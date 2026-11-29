/**
 * The text a person shares to get paid. With a request link: "Pay @handle 25.00 QUSDC on Tidewire: <link>". Without one: the
 * handle and the address, with the network, so nobody sends on the wrong chain. Pure, so it is unit-tested.
 */
export function shareText(input: {
  handle: string | null;
  address: string;
  tokenSymbol: string;
  request: { amount: string; url: string } | null;
}): string {
  const who = input.handle ? `@${input.handle}` : 'me';
  if (input.request) {
    return `Pay ${who} ${input.request.amount} ${input.tokenSymbol} on Tidewire: ${input.request.url}`;
  }
  return input.handle
    ? `Pay @${input.handle} on Tidewire. Send ${input.tokenSymbol} on QIE Mainnet to ${input.address}`
    : `Send ${input.tokenSymbol} on QIE Mainnet to ${input.address}`;
}
