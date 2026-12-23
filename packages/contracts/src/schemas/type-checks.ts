/**
 * Compile-time check that schemas and types agree in both directions. A mismatch makes `tsc` fail.
 * Add a line here for every type exported from the root entry.
 */
import type { z } from 'zod';
import type * as types from '../index.js';
import type * as schemas from './index.js';

/** True only for identical types, so a missing optional field counts as a difference. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

// The helper itself: these pairs are assignable both ways, or nearly, and still differ.
export type _HelperChecks = [
  Assert<Equal<Equal<{ a: 1; b?: 2 }, { a: 1 }>, false>>,
  Assert<Equal<Equal<{ a: 1 | 2 }, { a: 1 }>, false>>,
  Assert<Equal<Equal<{ x: { a: 1; b?: 2 } } | 1, { x: { a: 1 } } | 1>, false>>,
];

export type _SchemaTypeChecks = [
  Assert<Equal<z.infer<typeof schemas.selectorSchema>, types.Selector>>,
  Assert<Equal<z.infer<typeof schemas.elementGradeSchema>, types.ElementGrade>>,
  Assert<Equal<z.infer<typeof schemas.elementTargetSchema>, types.ElementTarget>>,
  Assert<Equal<z.infer<typeof schemas.buttonActionSchema>, types.ButtonAction>>,
  Assert<Equal<z.infer<typeof schemas.openPageActionSchema>, types.OpenPageAction>>,
  Assert<Equal<z.infer<typeof schemas.startFlowActionSchema>, types.StartFlowAction>>,
  Assert<Equal<z.infer<typeof schemas.blockSchema>, types.Block>>,
  Assert<Equal<z.infer<typeof schemas.traitValueSchema>, types.TraitValue>>,
  Assert<Equal<z.infer<typeof schemas.traitsSchema>, types.Traits>>,
  Assert<Equal<z.infer<typeof schemas.pageRuleSchema>, types.PageRule>>,
  Assert<Equal<z.infer<typeof schemas.personRuleSchema>, types.PersonRule>>,
  Assert<Equal<z.infer<typeof schemas.personRulesSchema>, types.PersonRules>>,
  Assert<Equal<z.infer<typeof schemas.triggerSchema>, types.Trigger>>,
  Assert<Equal<z.infer<typeof schemas.repeatSchema>, types.Repeat>>,
  Assert<Equal<z.infer<typeof schemas.targetingSchema>, types.Targeting>>,
  Assert<Equal<z.infer<typeof schemas.sizeSchema>, types.Size>>,
  Assert<Equal<z.infer<typeof schemas.sideSchema>, types.Side>>,
  Assert<Equal<z.infer<typeof schemas.cornerSchema>, types.Corner>>,
  Assert<Equal<z.infer<typeof schemas.tourFlowSchema>, types.TourFlow>>,
  Assert<Equal<z.infer<typeof schemas.checklistFlowSchema>, types.ChecklistFlow>>,
  Assert<Equal<z.infer<typeof schemas.announcementFlowSchema>, types.AnnouncementFlow>>,
  Assert<Equal<z.infer<typeof schemas.hotspotFlowSchema>, types.HotspotFlow>>,
  Assert<Equal<z.infer<typeof schemas.surveyFlowSchema>, types.SurveyFlow>>,
  Assert<Equal<z.infer<typeof schemas.resourceCenterFlowSchema>, types.ResourceCenterFlow>>,
  Assert<Equal<z.infer<typeof schemas.flowSchema>, types.Flow>>,
  Assert<Equal<z.infer<typeof schemas.flowTypeSchema>, types.FlowType>>,
  Assert<Equal<z.infer<typeof schemas.tourContentSchema>, types.TourContent>>,
  Assert<Equal<z.infer<typeof schemas.tourStepSchema>, types.TourStep>>,
  Assert<Equal<z.infer<typeof schemas.stepAdvanceSchema>, types.StepAdvance>>,
  Assert<Equal<z.infer<typeof schemas.checklistContentSchema>, types.ChecklistContent>>,
  Assert<Equal<z.infer<typeof schemas.checklistItemSchema>, types.ChecklistItem>>,
  Assert<Equal<z.infer<typeof schemas.announcementContentSchema>, types.AnnouncementContent>>,
  Assert<Equal<z.infer<typeof schemas.hotspotContentSchema>, types.HotspotContent>>,
  Assert<Equal<z.infer<typeof schemas.hotspotSchema>, types.Hotspot>>,
  Assert<Equal<z.infer<typeof schemas.surveyContentSchema>, types.SurveyContent>>,
  Assert<Equal<z.infer<typeof schemas.npsQuestionSchema>, types.NpsQuestion>>,
  Assert<Equal<z.infer<typeof schemas.ratingQuestionSchema>, types.RatingQuestion>>,
  Assert<Equal<z.infer<typeof schemas.choiceQuestionSchema>, types.ChoiceQuestion>>,
  Assert<Equal<z.infer<typeof schemas.textQuestionSchema>, types.TextQuestion>>,
  Assert<Equal<z.infer<typeof schemas.surveyQuestionSchema>, types.SurveyQuestion>>,
  Assert<Equal<z.infer<typeof schemas.resourceCenterContentSchema>, types.ResourceCenterContent>>,
  Assert<Equal<z.infer<typeof schemas.resourceSectionSchema>, types.ResourceSection>>,
  Assert<Equal<z.infer<typeof schemas.contactActionSchema>, types.ContactAction>>,
  Assert<Equal<z.infer<typeof schemas.releasePointerSchema>, types.ReleasePointer>>,
  Assert<Equal<z.infer<typeof schemas.releaseSchema>, types.Release>>,
  Assert<Equal<z.infer<typeof schemas.themeSchema>, types.Theme>>,
  Assert<Equal<z.infer<typeof schemas.languageSchema>, types.Language>>,
  Assert<Equal<z.infer<typeof schemas.languagesSchema>, types.Languages>>,
  Assert<Equal<z.infer<typeof schemas.translationSchema>, types.Translation>>,
  Assert<Equal<z.infer<typeof schemas.frequencyLimitsSchema>, types.FrequencyLimits>>,
  Assert<Equal<z.infer<typeof schemas.productUpdateSchema>, types.ProductUpdate>>,
  Assert<Equal<z.infer<typeof schemas.articleIndexSchema>, types.ArticleIndex>>,
  Assert<Equal<z.infer<typeof schemas.articleCollectionSchema>, types.ArticleCollection>>,
  Assert<Equal<z.infer<typeof schemas.articleEntrySchema>, types.ArticleEntry>>,
  Assert<Equal<z.infer<typeof schemas.sdkEventSchema>, types.SdkEvent>>,
  Assert<Equal<z.infer<typeof schemas.sdkEventTypeSchema>, types.SdkEventType>>,
  Assert<Equal<z.infer<typeof schemas.guideShownEventSchema>, types.GuideShownEvent>>,
  Assert<Equal<z.infer<typeof schemas.stepViewedEventSchema>, types.StepViewedEvent>>,
  Assert<Equal<z.infer<typeof schemas.guideCompletedEventSchema>, types.GuideCompletedEvent>>,
  Assert<Equal<z.infer<typeof schemas.guideDismissedEventSchema>, types.GuideDismissedEvent>>,
  Assert<Equal<z.infer<typeof schemas.guideLostEventSchema>, types.GuideLostEvent>>,
  Assert<Equal<z.infer<typeof schemas.checklistItemCompletedEventSchema>, types.ChecklistItemCompletedEvent>>,
  Assert<Equal<z.infer<typeof schemas.hotspotOpenedEventSchema>, types.HotspotOpenedEvent>>,
  Assert<Equal<z.infer<typeof schemas.surveyAnsweredEventSchema>, types.SurveyAnsweredEvent>>,
  Assert<Equal<z.infer<typeof schemas.surveyAnswerSchema>, types.SurveyAnswer>>,
  Assert<Equal<z.infer<typeof schemas.resourceClickedEventSchema>, types.ResourceClickedEvent>>,
  Assert<Equal<z.infer<typeof schemas.articleViewedEventSchema>, types.ArticleViewedEvent>>,
  Assert<Equal<z.infer<typeof schemas.hostEventSchema>, types.HostEvent>>,
  Assert<Equal<z.infer<typeof schemas.eventPersonSchema>, types.EventPerson>>,
  Assert<Equal<z.infer<typeof schemas.eventBatchSchema>, types.EventBatch>>,
<<<<<<< HEAD
  Assert<Equal<z.infer<typeof schemas.memberRoleSchema>, types.MemberRole>>,
  Assert<Equal<z.infer<typeof schemas.newWorkspaceSchema>, types.NewWorkspace>>,
  Assert<Equal<z.infer<typeof schemas.workspaceChangeSchema>, types.WorkspaceChange>>,
  Assert<Equal<z.infer<typeof schemas.memberChangeSchema>, types.MemberChange>>,
  Assert<Equal<z.infer<typeof schemas.newInvitationSchema>, types.NewInvitation>>,
  Assert<Equal<z.infer<typeof schemas.invitationAnswerSchema>, types.InvitationAnswer>>,
=======
  Assert<Equal<z.infer<typeof schemas.newProjectKeySchema>, types.NewProjectKey>>,
>>>>>>> origin/dev
];
