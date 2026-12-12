@web @regression @leads @crm
Feature: Leads - Find Lead

  # a longer id must not match @tc-001
  @tc-0011
  Scenario: TC0011 - Not TC001 (id prefix trap)
    Then nothing

  @regression @tc-007
  Scenario Outline: TC007 - Find a lead by <field>
    When I find a lead by "<field>"
    Examples:
      | field |
      | first |
      | last  |

  Scenario: Untagged scenario
    Then nothing
