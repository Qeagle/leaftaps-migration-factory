@web @leads
Feature: Leads - Create Lead

  Background:
    Given I am logged in to LeafTaps
    And I open the Create Lead form

  @smoke
  Scenario: Create a lead by hand
    Then the View Lead page should be displayed
