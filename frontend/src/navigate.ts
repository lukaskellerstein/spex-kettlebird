/** Leaves for another page, such as the payment page. Its own module so that tests can see it. */
export const goTo = (url: string) => window.location.assign(url)
