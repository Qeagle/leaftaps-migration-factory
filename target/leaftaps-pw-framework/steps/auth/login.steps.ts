import { Given } from '../bdd';

// The session is already authenticated by the worker-scoped login in the base
// fixture; this step just lands on the post-login home page.
Given('I am logged in to LeafTaps', async ({ crmHomePage }) => {
  await crmHomePage.gotoHome();
});
