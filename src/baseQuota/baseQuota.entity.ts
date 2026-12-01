import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'
import { BaseEntity } from '../shared/db/baseEntity.entity.js'

@Entity()
export class BaseQuota extends BaseEntity {
    @PrimaryKey()
    id!: number

    @Property({ nullable: false })
    value!: number

    @Property({ onCreate: () => new Date() })
    creation_date: Date = new Date()}
//