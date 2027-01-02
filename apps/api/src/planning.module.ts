/** Budgets, recurring items, investments, committees, people, the overview and statement imports. */
import { AssistantController, AssistantService } from './assistant/assistant';
import { AutomationController, AutomationService } from './automation/automation';
import { InsightsService } from './automation/insights';
import { BudgetsController, BudgetsService } from './budgets/budgets';
import { CommitteesController, CommitteesService } from './committees/committees';
import { ImportsController, ImportsService } from './imports/imports';
import { InvestmentsController, InvestmentsService } from './investments/investments';
import { OverviewController, OverviewService } from './overview/overview';
import { PeopleController, PeopleService } from './people/people';
import { RecurringController, RecurringService } from './recurring/recurring';

export const planningControllers = [
  BudgetsController, RecurringController, InvestmentsController, CommitteesController, PeopleController, OverviewController,
  ImportsController, AutomationController, AssistantController,
];
export const planningProviders = [
  BudgetsService, RecurringService, InvestmentsService, CommitteesService, PeopleService, OverviewService,
  ImportsService, AutomationService, InsightsService, AssistantService,
];
