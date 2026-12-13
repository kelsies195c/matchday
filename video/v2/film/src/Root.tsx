import React from 'react';
import {Composition} from 'remotion';
import {Story, STORY_FRAMES, FPS, W, H} from './Story';

export const Root: React.FC = () => <Composition id="story" component={Story} durationInFrames={STORY_FRAMES} fps={FPS} width={W} height={H} />;
