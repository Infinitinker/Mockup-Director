/** The models the gallery shows, in display order, and finding one by id. */
import type { ModelDefinition } from '../core/types/model.ts';
import { boxModel } from './box/index.ts';
import { dielineBoxModel } from './box/dieline.ts';
import { slimBoxModel } from './box/slim.ts';
import { blurayDiscModel, boxDiscModel, cdDiscModel, dvdDiscModel } from './composites/index.ts';
import { discModel } from './disc/index.ts';
import { cdCaseModel } from './disc/jewelCase/index.ts';
import { blurayModel, dvdModel } from './disc/keepCase/index.ts';
import { hardcoverModel, paperbackModel } from './book/bound.ts';
import { spiralNotebookModel } from './book/notebook.ts';
import { brochureModel } from './print/flat/brochure.ts';
import { businessCardModel } from './print/flat/businessCard.ts';
import { flyerModel } from './print/flat/flyer.ts';
import { plasticCardModel } from './print/flat/plasticCard.ts';
import { postcardModel } from './print/flat/postcard.ts';
import { bifoldModel } from './print/folded/bifold.ts';
import { greetingCardModel } from './print/folded/greetingCard.ts';
import { trifoldModel } from './print/folded/trifold.ts';
import { laptopModel } from './device/computer/laptop.ts';
import { monitorModel } from './device/computer/monitor.ts';
import { phoneModel } from './device/handheld/phone.ts';
import { tabletModel } from './device/handheld/tablet.ts';
import { browserWindowModel } from './device/screen/browser.ts';
import { screenshotModel } from './device/screen/screenshot.ts';

/**
 * All models shown in the gallery, in display order (the gallery groups them by category and
 * keeps this order inside each group). Every "... with disc" composite follows its base model.
 */
export const MODELS: ModelDefinition[] = [
  boxModel,
  dielineBoxModel,
  slimBoxModel,
  boxDiscModel,
  dvdModel,
  dvdDiscModel,
  blurayModel,
  blurayDiscModel,
  cdCaseModel,
  cdDiscModel,
  discModel,
  hardcoverModel,
  paperbackModel,
  spiralNotebookModel,
  businessCardModel,
  flyerModel,
  postcardModel,
  plasticCardModel,
  brochureModel,
  trifoldModel,
  greetingCardModel,
  bifoldModel,
  phoneModel,
  tabletModel,
  laptopModel,
  monitorModel,
  screenshotModel,
  browserWindowModel,
];

export function getModel(id: string): ModelDefinition {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}
