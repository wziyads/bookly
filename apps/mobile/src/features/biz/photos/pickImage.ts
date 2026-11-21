import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

const LONG_SIDE = 1600;

/**
 * Lets the user pick one image from their library, scaled to at most 1600 px on its long side and saved as JPEG.
 * Resolves with a local uri, or null when the user cancels.
 */
export async function pickImage(): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (picked.canceled || !picked.assets?.length) return null;
  const image = await ImageManipulator.manipulate(picked.assets[0].uri, { maxWidth: LONG_SIDE, maxHeight: LONG_SIDE }).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return saved.uri;
}
