// Add ?demo to the address to run on made-up data, with nothing saved.
export const config = { demo: /[?&]demo\b/.test(location.search) };
