/** Budgets, recurring items, investments, committees, people and the overview. */
import { BudgetsController, BudgetsService } from './budgets/budgets';
import { CommitteesController, CommitteesService } from './committees/committees';
import { InvestmentsController, InvestmentsService } from './investments/investments';
import { OverviewController, OverviewService } from './overview/overview';
import { PeopleController, PeopleService } from './people/people';
import { RecurringController, RecurringService } from './recurring/recurring';

export const planningControllers = [
  BudgetsController, RecurringController, InvestmentsController, CommitteesController, PeopleController, OverviewController,
];
export const planningProviders = [
  BudgetsService, RecurringService, InvestmentsService, CommitteesService, PeopleService, OverviewService,
];
