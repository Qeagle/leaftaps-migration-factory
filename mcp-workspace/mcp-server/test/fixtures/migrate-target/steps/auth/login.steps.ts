import { Given } from '../bdd';

Given('I am logged in to LeafTaps', async ({ crmHomePage }) => {
  await crmHomePage.gotoHome();
});
