@web @regression @leads @crm
Feature: Leads - Create Lead
  Migrated from the Selenium suite (TC001). Runs against the shared public
  LeafTaps instance; every scenario creates uniquely named data.

  Background:
    Given I am logged in to LeafTaps
    And I open the Create Lead form

  @smoke @tc-001
  Scenario: TC001 - Create a lead with the mandatory fields
    When I create a lead with a unique company and last name
    Then the View Lead page should be displayed
    And the lead details should match what I entered
