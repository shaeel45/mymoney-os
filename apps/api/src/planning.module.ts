/** Budgets, recurring items, investments, committees, people, the overview and statement imports. */
import { BudgetsController, BudgetsService } from './budgets/budgets';
import { CommitteesController, CommitteesService } from './committees/committees';
import { ImportsController, ImportsService } from './imports/imports';
import { InvestmentsController, InvestmentsService } from './investments/investments';
import { OverviewController, OverviewService } from './overview/overview';
import { PeopleController, PeopleService } from './people/people';
import { RecurringController, RecurringService } from './recurring/recurring';

export const planningControllers = [
  BudgetsController, RecurringController, InvestmentsController, CommitteesController, PeopleController, OverviewController,
  ImportsController,
];
export const planningProviders = [
  BudgetsService, RecurringService, InvestmentsService, CommitteesService, PeopleService, OverviewService,
  ImportsService,
];
