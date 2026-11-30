import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsNotEmpty, IsString } from 'class-validator';
import type { BooksBanner } from '../contract';
import { role } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { AllowsBooksWrite, CurrentSession, Roles } from '../common/decorators';
import type { SessionState } from '../common/session';
import { BooksService } from './books.service';

class OpenBooksDto {
  @IsString()
  @IsNotEmpty()
  reason!: string;
}

@Controller('shops')
@UseGuards(AuthGuard)
@Roles(role.super_admin)
export class BooksController {
  constructor(private readonly books: BooksService) {}

  @Post(':id/books')
  @AllowsBooksWrite()
  @HttpCode(200)
  open(
    @Param('id') id: string,
    @Body() body: OpenBooksDto,
    @CurrentSession() session: SessionState,
  ): Promise<BooksBanner> {
    return this.books.open(session.userId, id, body.reason);
  }

  @Post(':id/books/end')
  @AllowsBooksWrite()
  @HttpCode(204)
  end(
    @Param('id') id: string,
    @CurrentSession() session: SessionState,
  ): Promise<void> {
    return this.books.end(session.userId, id);
  }
}
